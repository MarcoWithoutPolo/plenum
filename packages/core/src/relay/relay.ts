import { join } from 'node:path';
import type {
  AgentEvent,
  BrainEvent,
  BrainEventKind,
  Project,
  RelayMessage,
  RelayNote,
  RelayOptions,
  RelayStep,
  Seat,
} from '@plenum/shared';
import { builderPermissions } from '../adapters/permissions.js';
import { looksLikeLimit, limitResetsAt } from '../adapters/kit/limits.js';
import { recordUsage, type EngineContext } from '../chat/service.js';
import { seatLabel } from '../chat/transcript.js';
import { collect, type RunResult } from '../collect.js';
import type { Governor } from '../governor/governor.js';
import { shortReason } from '../governor/governor.js';
import { acquireLock } from '../brain/lock.js';
import { displayCommand, displayPath } from '../brain/brain.js';
import { runShell } from '../process.js';
import { seatOptions } from '../seats.js';
import { linkSignals } from '../signals.js';
import { commitIdentity, git, headCommit, type Workspace } from '../workspace/git.js';
import { relayPrompt, type Handover } from './brief.js';
import { checkerPrompt, chooseChecker, notesMessage, parseNotes } from './checker.js';
import { splitProgress } from './progress.js';

export interface RelayRunOptions {
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  wakes?: () => number;
  /** Run the outside checker now (Check now), after any request still waiting. */
  check?: boolean;
}

export type RelayOutcome =
  | { kind: 'idle'; reason: string }
  | { kind: 'stopped'; reason: string }
  | { kind: 'error'; reason: string };

/** How long one turn may run before it's stopped (a long build, tests and all). */
const TURN_TIMEOUT = 60 * 60_000;
/** How long the test command may run. */
const TEST_TIMEOUT = 15 * 60_000;
/** The longest single wait for usage before looking again. */
const MAX_WAIT = 30 * 60_000;

/**
 * A relay (1.5): one AI at a time works in the relay's branch, in a conversation with you. When
 * it runs out mid-work, the next AI in your order carries on from the same files with a brief of
 * everything so far. Every turn ends in a checkpoint commit you can rewind to.
 */
export class Relay {
  private signal: AbortSignal | undefined;
  /** Set while a turn was cut off and the next AI must take over this same request. */
  private handover: Handover | undefined;

  constructor(
    private readonly ctx: EngineContext,
    private readonly projectId: string,
    private readonly workspace: Workspace,
    private readonly opts: {
      governor: Governor;
      onEvent?: (event: BrainEvent) => void;
      onMessage?: (message: RelayMessage) => void;
      /** Tests shorten these. */
      turnTimeoutMs?: number;
      testTimeoutMs?: number;
      quietMs?: number;
    },
  ) {}

  private get store() {
    return this.ctx.store;
  }

  private project(): Project {
    const p = this.store.projects.get(this.projectId);
    if (!p) throw new Error(`Relay not found: ${this.projectId}`);
    return p;
  }

  private options(): RelayOptions {
    return this.project().relay ?? defaultRelayOptions([]);
  }

  private setOptions(patch: Partial<RelayOptions>): RelayOptions {
    const next = { ...this.options(), ...patch };
    this.store.projects.update(this.projectId, { relay: next });
    return next;
  }

  private log(
    kind: BrainEventKind,
    message: string,
    extra: { provider?: Seat['provider']; data?: unknown } = {},
  ) {
    const event = this.store.projects.log({
      projectId: this.projectId,
      kind,
      message,
      provider: extra.provider ?? null,
      ...(extra.data !== undefined && { data: extra.data }),
    });
    this.opts.onEvent?.(event);
  }

  private add(input: Omit<Parameters<EngineContext['store']['relay']['add']>[0], 'projectId'>) {
    const message = this.store.relay.add({ projectId: this.projectId, ...input });
    this.opts.onMessage?.(message);
    return message;
  }

  async run(options: RelayRunOptions = {}): Promise<RelayOutcome> {
    const lock = acquireLock(join(this.workspace.root, 'run.lock'));
    const joined = linkSignals(options.signal);
    this.signal = joined.signal;
    try {
      await this.workspace.prepare(this.project().baseBranch);
      this.handover = restoreHandover(this.store.relay.list(this.projectId));
      this.store.projects.setStatus(this.projectId, 'running');
      let checkAsked = options.check === true;
      for (;;) {
        if (this.signal.aborted) return this.stopped();
        const request = pendingRequest(this.store.relay.list(this.projectId));
        if (request) {
          const outcome = await this.turn(request, options);
          if (outcome) return outcome;
          continue;
        }
        if (checkAsked) {
          checkAsked = false;
          const outcome = await this.check();
          if (outcome) return outcome;
          continue;
        }
        break;
      }
      const reason = 'Waiting for your next message';
      this.store.projects.setStatus(this.projectId, 'idle', reason);
      return { kind: 'idle', reason };
    } finally {
      this.signal = undefined;
      joined.dispose();
      lock.release();
    }
  }

  private stopped(): RelayOutcome {
    const p = this.project();
    if (p.status !== 'stopped')
      this.store.projects.setStatus(this.projectId, 'stopped', 'Stopped by you');
    return { kind: 'stopped', reason: this.project().statusReason ?? 'Stopped by you' };
  }

  /** Seats that can work in this relay now, in your order, skipping CLIs that can't keep its permissions. */
  private order(): Seat[] {
    const project = this.project();
    const permissions = this.permissions(project);
    return this.options().order.filter((s) => {
      const adapter = this.ctx.adapters.get(s.provider);
      return adapter && !adapter.permissionGap?.(permissions);
    });
  }

  private permissions(project: Project) {
    const test = project.testCommand ?? project.proposedTestCommand;
    return builderPermissions(project.permissions, {
      ...(project.permissions.level === 3 && test && { commands: [test] }),
    });
  }

  /**
   * One request, from the first try to its answer: if the AI runs out on the way, the next one
   * carries on, and when nobody can work it waits. Returns an outcome only when the run ends.
   */
  private async turn(
    request: { text: string; afterId: number },
    options: RelayRunOptions,
  ): Promise<RelayOutcome | undefined> {
    const sleep = options.sleep ?? ((ms: number, s?: AbortSignal) => wait(ms, s));
    for (;;) {
      if (this.signal?.aborted) return this.stopped();
      const relay = this.options();
      const order = this.order();
      if (!order.length) {
        const reason =
          'No AI in this relay can work with its permissions. Change the team or the permissions.';
        this.add({ kind: 'error', text: reason });
        this.store.projects.setStatus(this.projectId, 'idle', reason);
        return { kind: 'error', reason };
      }
      const current = relay.current && order.find((s) => sameSeat(s, relay.current!));
      const candidates = current ? [current, ...nextSeats(order, current, relay.goBack)] : order;
      const pick = this.opts.governor.pick(candidates);
      if (!pick.seat) {
        const until = pick.until;
        const reason = `Waiting: no AI in this relay has usage left${until ? ` until ${clock(until)}` : ''}`;
        this.store.projects.setStatus(this.projectId, 'waiting', reason);
        this.log('wait', reason, { data: { until } });
        const seen = options.wakes?.() ?? 0;
        const ms = until ? Math.min(MAX_WAIT, Math.max(30_000, until - Date.now())) : 5 * 60_000;
        if ((options.wakes?.() ?? 0) === seen) await sleep(ms, this.signal);
        if (this.signal?.aborted) return this.stopped();
        this.store.projects.setStatus(this.projectId, 'running');
        continue;
      }
      const seat = pick.seat;
      // Someone else takes the work at the start of a turn (the last one ran out earlier, or
      // you changed the order): say so, and they start from the brief.
      if (relay.current && !sameSeat(seat, relay.current) && !this.handover) {
        this.add({
          kind: 'handover',
          provider: seat.provider,
          text: `${seatLabel(seat)} takes over from ${seatLabel(relay.current)}`,
          data: { from: relay.current, to: seat, reason: 'switched' },
        });
        this.setOptions({ current: seat, session: null });
      } else if (!relay.current) {
        this.setOptions({ current: seat, session: null });
      }

      const before = await headCommit(this.workspace.integrationPath).catch(() => null);
      const result = await this.work(seat, request.text);
      const checkpoint = await this.checkpoint(`${seatLabel(seat)}: ${request.text.slice(0, 60)}`);

      if (this.signal?.aborted) return this.stopped();
      if (result.rateLimited || result.stalled) {
        // Cut off mid-work: the next AI takes this same request from here.
        const why = result.rateLimited
          ? `${seatLabel(seat)} ran out of usage (${shortReason(result.rateLimited.message) || 'usage limit'})`
          : `${seatLabel(seat)} went quiet and was stopped`;
        const chosen = this.switchedDuring(seat);
        const next = chosen
          ? { seat: chosen }
          : this.opts.governor.pick(nextSeats(order, seat, this.options().goBack));
        this.handover = { from: seat, reason: why, steps: result.steps };
        this.add({
          kind: 'handover',
          provider: next.seat?.provider ?? null,
          text: next.seat
            ? `${why}. ${seatLabel(next.seat)} carries on from here.`
            : `${why}. Nobody else has usage left; it carries on when someone does.`,
          data: { from: seat, to: next.seat ?? null, reason: why, steps: result.steps },
          checkpoint,
        });
        this.log('wait', why, { provider: seat.provider });
        this.setOptions({ current: next.seat ?? seat, session: null });
        continue;
      }
      if (!result.ok) {
        const reason =
          result.errors[0]?.slice(0, 500) || `${seatLabel(seat)} stopped without an answer`;
        this.add({ kind: 'error', provider: seat.provider, text: reason, checkpoint });
        this.handover = undefined;
        const message = `${seatLabel(seat)} couldn't finish: ${reason}`;
        this.store.projects.setStatus(this.projectId, 'idle', message.slice(0, 300));
        return { kind: 'error', reason: message };
      }
      this.handover = undefined;
      const { text, progress } = splitProgress(result.text);
      this.add({
        kind: 'ai',
        provider: seat.provider,
        model: result.model ?? seat.model ?? null,
        text: text || 'Done.',
        data: { files: result.files, steps: result.steps, ...(progress && { progress }) },
        checkpoint,
      });
      // You picked someone else while it worked: they take the next turn, from the brief.
      const chosen = this.switchedDuring(seat);
      this.setOptions({
        current: chosen ?? seat,
        session: chosen ? null : (result.sessionId ?? null),
        ...(progress && { progress }),
      });
      await this.afterTurn(checkpoint !== null && checkpoint !== before, progress);
      return undefined;
    }
  }

  /** The AI you switched to while `seat` was working, if you did. */
  private switchedDuring(seat: Seat): Seat | undefined {
    const now = this.options().current;
    return now && !sameSeat(now, seat) ? now : undefined;
  }

  /** One CLI run in the relay's branch, with the steps it took and the files it touched. */
  private async work(
    seat: Seat,
    request: string,
  ): Promise<RunResult & { steps: string[]; files: string[] }> {
    const project = this.project();
    const relay = this.options();
    const adapter = this.ctx.adapters.get(seat.provider)!;
    const messages = this.store.relay.list(this.projectId);
    const resumed =
      !this.handover &&
      relay.session !== null &&
      relay.current !== null &&
      sameSeat(seat, relay.current) &&
      adapter.capabilities.resume;
    const prompt = relayPrompt({
      project,
      messages,
      progress: relay.progress,
      request,
      files: await this.changedFiles(),
      resumed,
      ...(this.handover && { handover: this.handover }),
      ...(failedTestsBefore(messages) && { failedTests: failedTestsBefore(messages) }),
    });
    const cwd = this.workspace.integrationPath;
    this.log('agent', `${seatLabel(seat)} is working${resumed ? '' : ' (from the brief)'}`, {
      provider: seat.provider,
    });
    const steps: string[] = [];
    const files = new Set<string>();
    const quietMs = this.opts.quietMs ?? adapter.capabilities.quietMs;
    const quiet = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      if (quietMs) timer = setTimeout(() => quiet.abort(), quietMs);
    };
    const { signal, dispose } = linkSignals(this.signal, quietMs ? quiet.signal : undefined);
    const watched = async function* (events: AsyncIterable<AgentEvent>) {
      arm();
      try {
        for await (const e of events) {
          arm();
          yield e;
        }
      } finally {
        clearTimeout(timer);
      }
    };
    const result = await collect(
      watched(
        adapter.run({
          prompt,
          cwd,
          role: 'builder',
          readOnly: false,
          permissions: this.permissions(project),
          timeoutMs: this.opts.turnTimeoutMs ?? TURN_TIMEOUT,
          signal,
          ...seatOptions(seat, this.store.settings),
          ...(resumed && { sessionId: relay.session! }),
        }),
      ),
      (event) => {
        if (event.type === 'file.edit') {
          const path = displayPath(event.path, cwd);
          if (!files.has(path)) {
            files.add(path);
            const step = `${event.kind === 'add' ? 'Created' : 'Edited'} ${path}`;
            steps.push(step);
            this.log('agent', step, { provider: seat.provider });
          }
        } else if (event.type === 'tool.call' && event.tool === 'shell') {
          const cmd = (event.input as { command?: unknown } | undefined)?.command;
          const text = displayCommand(Array.isArray(cmd) ? cmd.join(' ') : String(cmd ?? ''));
          if (text) {
            const step = `Ran ${text.slice(0, 200)}`;
            if (steps.at(-1) !== step) steps.push(step);
            this.log('agent', step, { provider: seat.provider });
          }
        }
      },
    ).finally(dispose);
    if (!result.ok && !result.rateLimited && looksLikeLimit(result.errors.join(' '))) {
      const resetsAt = limitResetsAt(result.errors.join(' '));
      result.rateLimited = {
        message: result.errors[0] ?? 'usage limit reached',
        ...(resetsAt && { resetsAt }),
      };
    }
    if (!result.ok && quiet.signal.aborted && !this.signal?.aborted) result.stalled = true;
    recordUsage(
      this.store,
      { seat, role: 'builder', source: 'project', refId: this.projectId },
      result,
    );
    this.opts.governor.observe(seat.provider, result);
    return { ...result, steps, files: [...files] };
  }

  /** Commit whatever the folder holds now; the commit (or the unchanged tip) is the checkpoint. */
  private async checkpoint(message: string): Promise<string | null> {
    const cwd = this.workspace.integrationPath;
    try {
      await git(cwd, ['add', '-A']);
      const status = (await git(cwd, ['status', '--porcelain'])).stdout.trim();
      if (status) {
        await git(cwd, [
          ...(await commitIdentity(cwd)),
          'commit',
          '--no-verify',
          '-q',
          '-m',
          `Relay: ${message}`,
        ]);
      }
      return await headCommit(cwd);
    } catch {
      return null;
    }
  }

  /** Files the relay's branch changed against your branch. */
  private async changedFiles(): Promise<string[]> {
    const p = this.project();
    const r = await git(
      this.workspace.integrationPath,
      ['diff', '--name-only', `${p.baseBranch}...HEAD`],
      true,
    );
    return r.stdout
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  }

  /** Tests after a turn that changed something, and the checker once the checklist is done. */
  private async afterTurn(changed: boolean, progress: RelayStep[] | null): Promise<void> {
    const project = this.project();
    const relay = this.options();
    const command = project.testCommand ?? project.proposedTestCommand;
    if (changed && relay.tests && command) {
      const run = await runShell(command, {
        cwd: this.workspace.integrationPath,
        timeoutMs: this.opts.testTimeoutMs ?? TEST_TIMEOUT,
        ...(this.signal && { signal: this.signal }),
      });
      if (this.signal?.aborted) return;
      const ok = run.code === 0;
      const output = run.output.trim().slice(-4000);
      this.add({
        kind: 'tests',
        text: ok
          ? `${command} passed`
          : `${command} failed${run.timedOut ? ' (timed out)' : ` (exit ${run.code})`}`,
        data: { ok, output },
      });
    }
    const finished = progress?.length && progress.every((s) => s.done);
    if (
      finished &&
      relay.checker &&
      changed &&
      !checkedSinceYourRequest(this.store.relay.list(this.projectId))
    ) {
      await this.check();
    }
  }

  /** The outside checker's sweep: notes on everything the relay changed. */
  private async check(): Promise<RelayOutcome | undefined> {
    const relay = this.options();
    const project = this.project();
    const messages = this.store.relay.list(this.projectId);
    const cwd = this.workspace.integrationPath;
    const range = `${project.baseBranch}...HEAD`;
    const stat = (await git(cwd, ['diff', '--stat', range], true)).stdout;
    const full = (await git(cwd, ['diff', range], true)).stdout;
    if (!full.trim()) {
      this.add({
        kind: 'checker',
        text: 'Nothing to check yet: no changes on this relay.',
        data: { notes: [], verdict: '' },
      });
      return undefined;
    }
    const pool = uniqueSeats([...project.routing.reviewer, ...relay.order]);
    const seats = chooseChecker(relay.checker ?? 'auto', pool, messages);
    const prompt = checkerPrompt({
      project,
      requests: messages.filter((m) => m.kind === 'you' && !m.rewound).map((m) => m.text),
      diff: full.slice(0, 60_000),
      stat,
      truncated: full.length > 60_000,
      ...(lastTests(messages) && { tests: lastTests(messages)! }),
    });
    const tried = new Set<string>();
    for (;;) {
      if (this.signal?.aborted) return this.stopped();
      const pick = this.opts.governor.pick(seats.filter((s) => !tried.has(s.provider)));
      if (!pick.seat) {
        this.add({
          kind: 'error',
          text: "The checker couldn't run: no AI has usage left to check. Try Check now later.",
        });
        return undefined;
      }
      const seat = pick.seat;
      tried.add(seat.provider);
      const adapter = this.ctx.adapters.get(seat.provider);
      if (!adapter) continue;
      this.log('review', `${seatLabel(seat)} is checking the whole change`, {
        provider: seat.provider,
      });
      const result = await collect(
        adapter.run({
          prompt,
          cwd,
          role: 'reviewer',
          readOnly: true,
          timeoutMs: this.opts.turnTimeoutMs ?? TURN_TIMEOUT,
          ...(this.signal && { signal: this.signal }),
          ...seatOptions(seat, this.store.settings),
        }),
      );
      if (!result.ok && !result.rateLimited && looksLikeLimit(result.errors.join(' '))) {
        result.rateLimited = { message: result.errors[0] ?? 'usage limit reached' };
      }
      recordUsage(
        this.store,
        { seat, role: 'reviewer', source: 'project', refId: this.projectId },
        result,
      );
      this.opts.governor.observe(seat.provider, result);
      if (this.signal?.aborted) return this.stopped();
      if (result.rateLimited) {
        this.log('wait', `${seatLabel(seat)} ran out while checking; the next AI checks`, {
          provider: seat.provider,
        });
        continue;
      }
      const parsed = result.ok ? parseNotes(result.text) : undefined;
      if (!parsed) {
        this.add({
          kind: 'error',
          provider: seat.provider,
          text: `The checker (${seatLabel(seat)}) didn't return readable notes${result.errors[0] ? `: ${result.errors[0].slice(0, 300)}` : ''}.`,
        });
        return undefined;
      }
      const counts = (['must', 'should', 'small'] as const)
        .map((s) => [s, parsed.notes.filter((n) => n.severity === s).length] as const)
        .filter(([, n]) => n > 0)
        .map(
          ([s, n]) => `${n} ${s === 'must' ? 'must fix' : s === 'should' ? 'should fix' : 'small'}`,
        );
      this.add({
        kind: 'checker',
        provider: seat.provider,
        model: result.model ?? seat.model ?? null,
        text: parsed.notes.length
          ? `${parsed.notes.length} notes: ${counts.join(', ')}`
          : 'No notes: the change looks right.',
        data: { notes: parsed.notes, verdict: parsed.verdict, checkpoint: await headCommit(cwd) },
      });
      return undefined;
    }
  }
}

/** Fresh relay options: your team's builders in order, the checker on auto, tests on. */
export function defaultRelayOptions(order: Seat[]): RelayOptions {
  return {
    order,
    current: null,
    checker: 'auto',
    tests: true,
    goBack: true,
    progress: [],
    session: null,
  };
}

/**
 * Who comes after `current` when it runs out: back to your first choice when that's on and it
 * isn't the one that ran out, then the rest in order after `current`, wrapping around.
 */
export function nextSeats(order: Seat[], current: Seat, goBack: boolean): Seat[] {
  const at = order.findIndex((s) => sameSeat(s, current));
  const rotation = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at))].filter(
    (s) => !sameSeat(s, current),
  );
  const first = order[0];
  if (goBack && first && !sameSeat(first, current)) {
    return [first, ...rotation.filter((s) => !sameSeat(s, first))];
  }
  return rotation;
}

export function sameSeat(a: Seat, b: Seat): boolean {
  return a.provider === b.provider && (a.model ?? '') === (b.model ?? '');
}

/**
 * The request waiting for an answer: your messages since the last answer (or error), joined.
 * Undefined when the last word was the AI's.
 */
export function pendingRequest(
  messages: RelayMessage[],
): { text: string; afterId: number } | undefined {
  const live = messages.filter((m) => !m.rewound);
  let i = live.length - 1;
  while (i >= 0 && live[i]!.kind !== 'you' && live[i]!.kind !== 'ai' && live[i]!.kind !== 'error')
    i--;
  if (i < 0 || live[i]!.kind !== 'you') return undefined;
  let start = i;
  while (start > 0) {
    const prev = live[start - 1]!;
    if (prev.kind === 'you') start--;
    else if (prev.kind === 'handover' || prev.kind === 'tests' || prev.kind === 'checker') start--;
    else break;
  }
  const asks = live.slice(start, i + 1).filter((m) => m.kind === 'you');
  return { text: asks.map((m) => m.text).join('\n\n'), afterId: asks[0]!.id };
}

/** After a restart mid-handover: the last entry was a handover, so the next AI still takes over. */
function restoreHandover(messages: RelayMessage[]): Handover | undefined {
  const last = messages.filter((m) => !m.rewound && m.kind !== 'tests').at(-1);
  if (last?.kind !== 'handover') return undefined;
  const d = (last.data ?? {}) as { from?: Seat; reason?: string; steps?: string[] };
  if (!d.from || d.reason === 'switched') return undefined;
  return { from: d.from, reason: d.reason ?? 'it stopped', steps: d.steps ?? [] };
}

/**
 * Has the checker swept since the last request you wrote yourself? Notes you sent don't count as
 * a new request: after their fix, Check now checks again, so the sweep never runs in a loop.
 */
export function checkedSinceYourRequest(messages: RelayMessage[]): boolean {
  const live = messages.filter((m) => !m.rewound);
  const asked = live.filter(
    (m) => m.kind === 'you' && !(m.data as { fromNotes?: number } | null)?.fromNotes,
  );
  const lastAsk = asked.at(-1)?.id ?? 0;
  return live.some((m) => m.kind === 'checker' && m.id > lastAsk);
}

function lastTests(messages: RelayMessage[]): { ok: boolean; output: string } | undefined {
  const t = messages.filter((m) => m.kind === 'tests' && !m.rewound).at(-1);
  const d = t?.data as { ok?: boolean; output?: string } | null | undefined;
  return d && typeof d.ok === 'boolean' ? { ok: d.ok, output: d.output ?? '' } : undefined;
}

/** The last test run's output, when it failed after the AI's last answer. */
function failedTestsBefore(messages: RelayMessage[]): string | undefined {
  const live = messages.filter((m) => !m.rewound);
  const lastAi = live.filter((m) => m.kind === 'ai').at(-1);
  const t = live.filter((m) => m.kind === 'tests').at(-1);
  if (!t || (lastAi && t.id < lastAi.id)) return undefined;
  const d = t.data as { ok?: boolean; output?: string } | null;
  return d && d.ok === false ? `${t.text}\n${d.output ?? ''}` : undefined;
}

function uniqueSeats(seats: Seat[]): Seat[] {
  const seen = new Set<string>();
  return seats.filter((s) => (seen.has(s.provider) ? false : (seen.add(s.provider), true)));
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

/* ── Things you do to a relay while nothing runs ──────────────────────────────── */

/**
 * Send the notes you picked (edited text wins) to the AI doing the work: they become your next
 * message. The rest are dismissed. Returns the new message.
 */
export function sendNotes(
  ctx: EngineContext,
  projectId: string,
  checkerId: number,
  picks: { id: string; text?: string }[],
): RelayMessage {
  const checker = ctx.store.relay.get(checkerId);
  if (!checker || checker.projectId !== projectId || checker.kind !== 'checker') {
    throw new Error('Those notes are gone.');
  }
  const data = (checker.data ?? {}) as { notes?: RelayNote[] };
  const notes = data.notes ?? [];
  const chosen = new Map(picks.map((p) => [p.id, p.text]));
  const sent: RelayNote[] = [];
  const next = notes.map((n) => {
    if (n.state !== 'open') return n;
    if (chosen.has(n.id)) {
      const edited = chosen.get(n.id)?.trim();
      const note: RelayNote = { ...n, ...(edited && { text: edited }), state: 'sent' };
      sent.push(note);
      return note;
    }
    return { ...n, state: 'dismissed' as const };
  });
  ctx.store.relay.update(checkerId, { data: { ...data, notes: next } });
  if (!sent.length) throw new Error('Pick at least one note to send.');
  return ctx.store.relay.add({
    projectId,
    kind: 'you',
    text: notesMessage(sent),
    data: { fromNotes: checkerId },
  });
}

/** Dismiss every open note on a checker entry. */
export function dismissNotes(ctx: EngineContext, projectId: string, checkerId: number): void {
  const checker = ctx.store.relay.get(checkerId);
  if (!checker || checker.projectId !== projectId) return;
  const data = (checker.data ?? {}) as { notes?: RelayNote[] };
  ctx.store.relay.update(checkerId, {
    data: {
      ...data,
      notes: (data.notes ?? []).map((n) => (n.state === 'open' ? { ...n, state: 'dismissed' } : n)),
    },
  });
}

/**
 * Rewind to an entry: the relay's branch goes back to the checkpoint it had then, everything
 * after is kept but marked undone, and the next AI starts from the brief (no stale session).
 */
export async function rewindRelay(
  ctx: EngineContext,
  workspace: Workspace,
  projectId: string,
  messageId: number,
): Promise<string> {
  const messages = ctx.store.relay.list(projectId).filter((m) => !m.rewound);
  const target = messages.find((m) => m.id === messageId);
  if (!target) throw new Error('That step is gone.');
  const project = ctx.store.projects.get(projectId)!;
  await workspace.prepare(project.baseBranch);
  const cwd = workspace.integrationPath;
  const upTo = messages.filter((m) => m.id <= messageId);
  const commit =
    upTo.filter((m) => m.checkpoint).at(-1)?.checkpoint ??
    (await git(cwd, ['merge-base', project.baseBranch, 'HEAD'])).stdout.trim();
  await git(cwd, ['reset', '-q', '--hard', commit]);
  ctx.store.relay.rewindAfter(projectId, messageId);
  const progress =
    (upTo.filter((m) => m.kind === 'ai').at(-1)?.data as { progress?: RelayStep[] } | null)
      ?.progress ?? [];
  const relay = project.relay ?? defaultRelayOptions(project.routing.builder);
  ctx.store.projects.update(projectId, { relay: { ...relay, progress, session: null } });
  ctx.store.projects.log({ projectId, kind: 'task', message: `Rewound to ${commit.slice(0, 8)}` });
  return commit;
}
