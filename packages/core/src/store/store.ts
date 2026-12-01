import type { DatabaseSync } from 'node:sqlite';
import {
  AgreementPoint,
  Attachment,
  type Message,
  type MessageKind,
  type MessageOutcome,
  type ProviderId,
  type Thread,
  type ThreadMode,
  type Usage,
} from '@plenum/shared';
import { openDatabase, transaction } from './db.js';
import { newId } from './ids.js';
import { ProjectStore } from './projects.js';
import { DecisionStore } from './decisions.js';
import { UsageStore } from './usage.js';
import { SettingsStore } from './settings.js';
import { SteeringStore } from './steering.js';
import { SnapshotStore } from './snapshots.js';
import { CatalogStore } from './catalogs.js';
import { RelayStore } from './relay.js';

export { newId };

/** A search result (1.3): a chat or council (by its best match), or a project, task or decision. */
export interface SearchHit {
  kind: 'message' | 'thread' | 'project' | 'task' | 'decision';
  ref: string;
  /** The chat or project it's in. */
  parent: string;
  where: 'chat' | 'council' | 'project';
  /** The chat's title or the project's name. */
  title: string;
  /** The text around the match, the matching words marked «like this». */
  snippet: string;
}

export interface NewMessage {
  role: 'user' | 'assistant';
  kind?: MessageKind;
  provider?: ProviderId | null;
  model?: string | null;
  effort?: string | null;
  content: string;
  ok?: boolean;
  error?: string | null;
  usage?: Usage | null;
  durationMs?: number | null;
  groupId?: string | null;
  outcome?: MessageOutcome | null;
  attachments?: Attachment[];
  points?: AgreementPoint[] | null;
}

export interface QuotaReading {
  provider: ProviderId;
  window: string;
  utilization: number | null;
  resetsAt: number | null;
  at: number;
}

type Row = Record<string, unknown>;

export class Store {
  readonly db: DatabaseSync;
  readonly projects: ProjectStore;
  readonly usage: UsageStore;
  readonly decisions: DecisionStore;
  readonly settings: SettingsStore;
  readonly steering: SteeringStore;
  readonly snapshots: SnapshotStore;
  readonly catalogs: CatalogStore;
  readonly relay: RelayStore;

  constructor(db: DatabaseSync | string = openDatabase()) {
    this.db = typeof db === 'string' ? openDatabase(db) : db;
    this.projects = new ProjectStore(this.db);
    this.usage = new UsageStore(this.db);
    this.decisions = new DecisionStore(this.db);
    this.settings = new SettingsStore(this.db);
    this.steering = new SteeringStore(this.db);
    this.snapshots = new SnapshotStore(this.db);
    this.catalogs = new CatalogStore(this.db);
    this.relay = new RelayStore(this.db);
  }

  close(): void {
    this.db.close();
  }

  /**
   * Trim what only grows (E15): project events older than `eventDays` and agent runs older
   * than `runDays`. A project's last 200 events always stay, however old, so its log still
   * says how it ended. Returns how many rows went.
   */
  prune(opts: { eventDays?: number; runDays?: number; now?: number } = {}): number {
    const now = opts.now ?? Date.now();
    const day = 86_400_000;
    const events = this.db
      .prepare(
        `DELETE FROM brain_events WHERE at < ? AND id NOT IN (
           SELECT id FROM (
             SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY id DESC) AS n
             FROM brain_events
           ) WHERE n <= 200
         )`,
      )
      .run(now - (opts.eventDays ?? 90) * day);
    const runs = this.db
      .prepare('DELETE FROM agent_runs WHERE at < ?')
      .run(now - (opts.runDays ?? 400) * day);
    return Number(events.changes) + Number(runs.changes);
  }

  createThread(input: {
    title?: string;
    mode?: ThreadMode;
    provider: ProviderId;
    model?: string | null;
    effort?: string | null;
  }): Thread {
    const now = Date.now();
    const thread: Thread = {
      id: newId('t'),
      title: input.title ?? 'New chat',
      mode: input.mode ?? 'chat',
      provider: input.provider,
      model: input.model ?? null,
      effort: input.effort ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO threads (id, title, mode, provider, model, effort, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        thread.id,
        thread.title,
        thread.mode,
        thread.provider,
        thread.model,
        thread.effort,
        now,
        now,
      );
    return thread;
  }

  getThread(id: string): Thread | undefined {
    const row = this.db.prepare('SELECT * FROM threads WHERE id = ?').get(id) as Row | undefined;
    return row && toThread(row);
  }

  /** Accepts a full id or a unique prefix, so the CLI can take short ids. */
  findThread(idOrPrefix: string): Thread | undefined {
    const exact = this.getThread(idOrPrefix);
    if (exact) return exact;
    const rows = this.db
      .prepare("SELECT * FROM threads WHERE id LIKE ? ESCAPE '!' LIMIT 2")
      .all(`${idOrPrefix.replace(/[!%_]/g, '!$&')}%`) as Row[];
    return rows.length === 1 ? toThread(rows[0]!) : undefined;
  }

  /**
   * Search chats, councils, projects, tasks and decisions (1.3): every word must appear (as a
   * word or the start of one), best matches first, with the matching words marked «like this».
   */
  search(query: string, limit = 30): SearchHit[] {
    const words = query
      .toLowerCase()
      .split(/[^\p{L}\p{N}_]+/u)
      .filter((w) => w.length > 0)
      .slice(0, 8);
    if (!words.length) return [];
    const match = words.map((w) => `"${w.replace(/"/g, '')}"*`).join(' ');
    const rows = this.db
      .prepare(
        `SELECT kind, ref, parent, snippet(search_index, 3, '«', '»', '…', 12) AS snippet
           FROM search_index WHERE search_index MATCH ? ORDER BY rank LIMIT ?`,
      )
      .all(match, limit * 2) as {
      kind: SearchHit['kind'];
      ref: string;
      parent: string;
      snippet: string;
    }[];
    const seen = new Set<string>();
    const hits: SearchHit[] = [];
    for (const r of rows) {
      // One hit per chat: its best message, or its title.
      const key =
        r.kind === 'message' || r.kind === 'thread' ? `t:${r.parent}` : `${r.kind}:${r.ref}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const inChat = r.kind === 'message' || r.kind === 'thread';
      const title = (
        inChat
          ? this.db.prepare('SELECT title, mode FROM threads WHERE id = ?').get(r.parent)
          : this.db
              .prepare("SELECT name AS title, 'project' AS mode FROM projects WHERE id = ?")
              .get(r.parent)
      ) as { title: string; mode: string } | undefined;
      if (!title) continue;
      hits.push({
        kind: r.kind,
        ref: r.ref,
        parent: r.parent,
        where: !inChat ? 'project' : title.mode === 'council' ? 'council' : 'chat',
        title: title.title,
        snippet: r.snippet.replace(/\s+/g, ' ').trim(),
      });
      if (hits.length === limit) break;
    }
    return hits;
  }

  listThreads(limit = 50): Thread[] {
    return (
      this.db.prepare('SELECT * FROM threads ORDER BY updated_at DESC LIMIT ?').all(limit) as Row[]
    ).map(toThread);
  }

  updateThread(
    id: string,
    patch: Partial<Pick<Thread, 'title' | 'provider' | 'model' | 'effort'>>,
  ): Thread | undefined {
    const current = this.getThread(id);
    if (!current) return undefined;
    const next = { ...current, ...patch, updatedAt: Date.now() };
    this.db
      .prepare(
        'UPDATE threads SET title = ?, provider = ?, model = ?, effort = ?, updated_at = ? WHERE id = ?',
      )
      .run(next.title, next.provider, next.model, next.effort, next.updatedAt, id);
    return next;
  }

  deleteThread(id: string): boolean {
    return this.db.prepare('DELETE FROM threads WHERE id = ?').run(id).changes > 0;
  }

  addMessage(threadId: string, input: NewMessage): Message {
    return transaction(this.db, () => {
      const { next } = this.db
        .prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM messages WHERE thread_id = ?')
        .get(threadId) as { next: number };
      const message: Message = {
        id: newId('m'),
        threadId,
        seq: next,
        role: input.role,
        kind: input.kind ?? 'message',
        provider: input.provider ?? null,
        model: input.model ?? null,
        effort: input.effort ?? null,
        content: input.content,
        ok: input.ok ?? true,
        error: input.error ?? null,
        usage: input.usage ?? null,
        durationMs: input.durationMs ?? null,
        groupId: input.groupId ?? null,
        outcome: input.outcome ?? null,
        attachments: input.attachments ?? [],
        points: input.points ?? null,
        createdAt: Date.now(),
      };
      this.db
        .prepare(
          `INSERT INTO messages (id, thread_id, seq, role, kind, provider, model, effort, content, ok, error,
             usage, duration_ms, group_id, created_at, outcome, attachments, points)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          message.id,
          threadId,
          message.seq,
          message.role,
          message.kind,
          message.provider,
          message.model,
          message.effort,
          message.content,
          message.ok ? 1 : 0,
          message.error,
          message.usage ? JSON.stringify(message.usage) : null,
          message.durationMs,
          message.groupId,
          message.createdAt,
          message.outcome,
          message.attachments.length ? JSON.stringify(message.attachments) : null,
          message.points ? JSON.stringify(message.points) : null,
        );
      this.db
        .prepare('UPDATE threads SET updated_at = ? WHERE id = ?')
        .run(message.createdAt, threadId);
      return message;
    });
  }

  getMessage(id: string): Message | undefined {
    const row = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Row | undefined;
    return row && toMessage(row);
  }

  /** Replace a message's answer in place (1.3: asking one council member again). */
  updateMessage(
    id: string,
    patch: Pick<
      NewMessage,
      | 'provider'
      | 'model'
      | 'effort'
      | 'content'
      | 'ok'
      | 'error'
      | 'usage'
      | 'durationMs'
      | 'outcome'
      | 'points'
    >,
  ): Message | undefined {
    const current = this.getMessage(id);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    this.db
      .prepare(
        `UPDATE messages SET provider = ?, model = ?, effort = ?, content = ?, ok = ?, error = ?,
           usage = ?, duration_ms = ?, outcome = ?, points = ? WHERE id = ?`,
      )
      .run(
        next.provider ?? null,
        next.model ?? null,
        next.effort ?? null,
        next.content,
        next.ok ? 1 : 0,
        next.error ?? null,
        next.usage ? JSON.stringify(next.usage) : null,
        next.durationMs ?? null,
        next.outcome ?? null,
        next.points ? JSON.stringify(next.points) : null,
        id,
      );
    // The search index follows (its trigger only sees inserts and deletes).
    this.db
      .prepare("UPDATE search_index SET body = ? WHERE kind = 'message' AND ref = ?")
      .run(next.content, id);
    return this.getMessage(id);
  }

  listMessages(threadId: string): Message[] {
    return (
      this.db
        .prepare('SELECT * FROM messages WHERE thread_id = ? ORDER BY seq')
        .all(threadId) as Row[]
    ).map(toMessage);
  }

  /** The provider CLI's own session for this thread, and the last message it has seen. */
  getProviderSession(
    threadId: string,
    provider: ProviderId,
  ): { sessionId: string; lastSeq: number } | undefined {
    const row = this.db
      .prepare(
        'SELECT session_id, last_seq FROM provider_sessions WHERE thread_id = ? AND provider = ?',
      )
      .get(threadId, provider) as { session_id: string; last_seq: number } | undefined;
    return row && { sessionId: row.session_id, lastSeq: row.last_seq };
  }

  setProviderSession(
    threadId: string,
    provider: ProviderId,
    sessionId: string,
    lastSeq: number,
  ): void {
    this.db
      .prepare(
        `INSERT INTO provider_sessions (thread_id, provider, session_id, last_seq) VALUES (?, ?, ?, ?)
         ON CONFLICT (thread_id, provider) DO UPDATE SET session_id = excluded.session_id, last_seq = excluded.last_seq`,
      )
      .run(threadId, provider, sessionId, lastSeq);
  }

  recordQuota(reading: QuotaReading): void {
    this.db
      .prepare(
        `INSERT INTO quota_readings (provider, window, utilization, resets_at, at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (provider, window) DO UPDATE SET
           utilization = excluded.utilization, resets_at = excluded.resets_at, at = excluded.at`,
      )
      .run(reading.provider, reading.window, reading.utilization, reading.resetsAt, reading.at);
  }

  listQuotas(): QuotaReading[] {
    return (
      this.db.prepare('SELECT * FROM quota_readings ORDER BY provider, window').all() as Row[]
    ).map((r) => ({
      provider: r.provider as ProviderId,
      window: r.window as string,
      utilization: (r.utilization as number | null) ?? null,
      resetsAt: (r.resets_at as number | null) ?? null,
      at: r.at as number,
    }));
  }
}

function toThread(r: Row): Thread {
  return {
    id: r.id as string,
    title: r.title as string,
    mode: r.mode as ThreadMode,
    provider: r.provider as ProviderId,
    model: (r.model as string | null) ?? null,
    effort: (r.effort as string | null) ?? null,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
  };
}

/** A JSON column checked against its schema; undefined when missing or not what it should be. */
function lenient<T>(
  v: unknown,
  schema: { safeParse: (x: unknown) => { success: boolean; data?: T } },
): T | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  try {
    const parsed = schema.safeParse(JSON.parse(v));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function toMessage(r: Row): Message {
  return {
    id: r.id as string,
    threadId: r.thread_id as string,
    seq: r.seq as number,
    role: r.role as Message['role'],
    kind: r.kind as MessageKind,
    provider: (r.provider as ProviderId | null) ?? null,
    model: (r.model as string | null) ?? null,
    effort: (r.effort as string | null) ?? null,
    content: r.content as string,
    ok: r.ok === 1,
    error: (r.error as string | null) ?? null,
    usage: r.usage ? (JSON.parse(r.usage as string) as Usage) : null,
    durationMs: (r.duration_ms as number | null) ?? null,
    groupId: (r.group_id as string | null) ?? null,
    outcome: (r.outcome as MessageOutcome | null) ?? null,
    attachments: lenient(r.attachments, Attachment.array()) ?? [],
    points: lenient(r.points, AgreementPoint.array()) ?? null,
    createdAt: r.created_at as number,
  };
}
