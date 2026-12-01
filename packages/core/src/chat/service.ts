import { homedir } from 'node:os';
import type {
  AgentEvent,
  Attachment,
  Message,
  ProviderId,
  Role,
  Seat,
  Thread,
} from '@plenum/shared';
import type { Adapter } from '../adapters/types.js';
import { collect, type RunResult } from '../collect.js';
import type { Store } from '../store/store.js';
import type { RunSource } from '../store/usage.js';
import { buildChatPrompt } from './transcript.js';
import { withAttachments } from './attachments.js';
import { seatOptions } from '../seats.js';
import { HARD_CAP } from '../governor/governor.js';

export interface EngineContext {
  store: Store;
  adapters: Map<ProviderId, Adapter>;
  /** Where chat CLIs run. Chat is read-only, so this is only the CLI's working directory. */
  cwd?: string;
}

export interface SendOptions {
  /** Switch this thread to another provider (and model) from this message on. */
  provider?: ProviderId;
  model?: string | null;
  /** Reasoning effort from this message on; null goes back to the CLI's setting. */
  effort?: string | null;
  onEvent?: (event: AgentEvent) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** 1.3: files and images saved with saveAttachment. */
  attachments?: Attachment[];
}

export interface SendResult {
  thread: Thread;
  user: Message;
  reply: Message;
  result: RunResult;
}

/** What a CLI says when the session asked for is gone (expired, deleted, unknown). */
const RESUME_REFUSED = /session|conversation|resume|no such thread|not found/i;

const DEFAULT_TIMEOUT_MS = 10 * 60_000;

export class ChatService {
  constructor(private readonly ctx: EngineContext) {}

  createThread(seat: Seat, title?: string): Thread {
    return this.ctx.store.createThread({
      provider: seat.provider,
      model: seat.model ?? null,
      effort: seat.effort ?? null,
      ...(title && { title }),
    });
  }

  async send(threadId: string, text: string, opts: SendOptions = {}): Promise<SendResult> {
    const { store } = this.ctx;
    let thread = store.getThread(threadId);
    if (!thread) throw new Error(`No such thread: ${threadId}`);
    if (!text.trim() && !opts.attachments?.length) throw new Error('Message is empty');

    const seat = resolveSeat(thread, opts);
    if (
      seat.provider !== thread.provider ||
      (seat.model ?? null) !== thread.model ||
      (seat.effort ?? null) !== thread.effort
    ) {
      thread = store.updateThread(thread.id, {
        provider: seat.provider,
        model: seat.model ?? null,
        effort: seat.effort ?? null,
      })!;
    }
    const adapter = this.adapter(seat.provider);

    const history = store.listMessages(thread.id);
    const user = store.addMessage(thread.id, {
      role: 'user',
      content: text,
      ...(opts.attachments?.length && { attachments: opts.attachments }),
    });
    const attached = withAttachments(
      buildChatPrompt(history, text, undefined),
      opts.attachments,
      adapter.capabilities.vision,
    );

    const session = store.getProviderSession(thread.id, seat.provider);
    const run = (resume: boolean) =>
      collect(
        adapter.run({
          prompt: withAttachments(
            buildChatPrompt(history, text, resume ? session?.lastSeq : undefined),
            opts.attachments,
            adapter.capabilities.vision,
          ).prompt,
          ...(attached.images.length && { images: attached.images }),
          cwd: this.ctx.cwd ?? homedir(),
          role: 'chat',
          readOnly: true,
          timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          ...seatOptions(seat, this.ctx.store.settings),
          ...(resume && session && { sessionId: session.sessionId }),
          ...(opts.signal && { signal: opts.signal }),
        }),
        opts.onEvent,
      );

    let result = await run(Boolean(session));
    // A CLI session can expire or be deleted: then, once, replay the history instead. Only
    // when the resume itself was refused; a timeout or any other failure would just cost the
    // same again (E14). The first run's usage counts too.
    if (
      !result.ok &&
      session &&
      !result.rateLimited &&
      !opts.signal?.aborted &&
      RESUME_REFUSED.test(result.errors.join(' ')) &&
      !/timed out/i.test(result.errors.join(' '))
    ) {
      recordUsage(store, { seat, role: 'chat', source: 'chat', refId: thread.id }, result);
      result = await run(false);
    }

    recordUsage(store, { seat, role: 'chat', source: 'chat', refId: thread.id }, result);
    const reply = store.addMessage(thread.id, {
      role: 'assistant',
      provider: seat.provider,
      model: result.model ?? seat.model ?? null,
      effort: seat.effort ?? null,
      content: result.text,
      ok: result.ok,
      error: result.ok ? null : (result.rateLimited?.message ?? result.errors[0] ?? 'No reply'),
      usage: result.usage,
      durationMs: result.durationMs,
    });
    if (result.ok && result.sessionId && adapter.capabilities.resume) {
      store.setProviderSession(thread.id, seat.provider, result.sessionId, reply.seq);
    }
    if (history.length === 0 && thread.title === 'New chat') {
      const first = text.trim() || opts.attachments?.[0]?.name || 'New chat';
      thread = store.updateThread(thread.id, { title: titleFrom(first) })!;
    }
    return { thread: store.getThread(thread.id)!, user, reply, result };
  }

  private adapter(provider: ProviderId): Adapter {
    const adapter = this.ctx.adapters.get(provider);
    if (!adapter) throw new Error(`Provider not available: ${provider}`);
    return adapter;
  }
}

function resolveSeat(thread: Thread, opts: SendOptions): Seat {
  if (opts.provider && opts.provider !== thread.provider) {
    return {
      provider: opts.provider,
      ...(opts.model && { model: opts.model }),
      ...(opts.effort && { effort: opts.effort }),
    };
  }
  const model = opts.model === undefined ? thread.model : opts.model;
  const effort = opts.effort === undefined ? thread.effort : opts.effort;
  return { provider: thread.provider, ...(model && { model }), ...(effort && { effort }) };
}

/** After every agent run: plan usage readings for the governor, and a usage-history row. */
export function recordUsage(
  store: Store,
  run: {
    seat: Seat;
    role: Role;
    source: RunSource;
    refId?: string | null;
    taskId?: string | null;
    imageTokens?: number;
    cancelled?: boolean;
  },
  result: RunResult,
): void {
  recordQuotas(store, run.seat.provider, result);
  store.usage.record({ ...run, result });
  // A model the CLI refused ("unavailable on Free", "not found") stops being offered.
  if (!result.ok && run.seat.model && result.errors.some((e) => MODEL_REFUSED.test(e))) {
    store.catalogs.markUnavailable(run.seat.provider, run.seat.model);
  } else if (result.ok && run.seat.model) {
    store.catalogs.markAvailable(run.seat.provider, run.seat.model);
  }
}

/** CLI messages that mean "this account can't use that model", not "the task failed". */
export const MODEL_REFUSED =
  /model (?:is )?unavailable|unavailable on (?:your|the|free)|not available (?:on|for|in) your|unknown model|model .*not found|invalid model|isn't downloaded/i;

export function recordQuotas(store: Store, provider: ProviderId, result: RunResult): void {
  const at = Date.now();
  for (const q of result.quotas) {
    store.recordQuota({
      provider,
      window: q.window,
      utilization: q.utilization ?? null,
      resetsAt: q.resetsAt ?? null,
      at,
    });
  }
  if (result.rateLimited) {
    // A spend cap or exhausted credits that names no reset still lasts: stored for an hour, so
    // a restart doesn't knock again in five minutes (E10).
    const hard = HARD_CAP.test(result.rateLimited.message ?? '');
    store.recordQuota({
      provider,
      window: 'limit',
      utilization: 1,
      resetsAt: result.rateLimited.resetsAt ?? (hard ? at + 60 * 60_000 : null),
      at,
    });
  }
}

export function titleFrom(text: string): string {
  const line = text.trim().split(/\r?\n/)[0] ?? '';
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}...` : line || 'New chat';
}
