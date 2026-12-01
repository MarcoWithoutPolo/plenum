import type { RelayMessage, RelayNote, Seat } from '@plenum/shared';
import {
  Relay,
  createRelay,
  parseSeat,
  projectWorkspace,
  seatLabel,
  storeGovernor,
  type Engine,
} from '@plenum/core';
import { bold, dim, paint, shortId } from './format.js';

export interface RelayArgs {
  sub: string | undefined;
  rest: string[];
  /** The relay order: "codex,claude". */
  use?: string;
  /** "claude", "auto" or "off". */
  checker?: string;
}

const USAGE = `Usage:
  plenum relay new <repo> "what you want done" [--use codex,claude] [--checker auto|off|claude]
                       one AI works at a time on its own branch; when it runs out, the next
                       in --use carries on (default: your team's builders)
  plenum relay send <id> "..."   your next message
  plenum relay check <id>        the outside checker's sweep, now
  plenum relay show <id>         the thread
  plenum relay list`;

/** `plenum relay …` (1.5). */
export async function relayCommand(engine: Engine, args: RelayArgs): Promise<number> {
  switch (args.sub) {
    case 'new': {
      const [repo, ...words] = args.rest;
      const message = words.join(' ').trim();
      if (!repo || !message) {
        console.error(USAGE);
        return 1;
      }
      const order = args.use ? args.use.split(',').map((s) => parseSeat(s)) : undefined;
      const project = await createRelay(engine.store, await engine.readySeats(), {
        repoPath: repo,
        message,
        ...(order && { order }),
        ...(args.checker && { checker: checker(args.checker) }),
      });
      console.log(
        `${bold(project.name)} ${dim(`· relay ${shortId(project.id)} on ${project.integrationBranch}`)}`,
      );
      return run(engine, project.id, false);
    }
    case 'send': {
      const project = find(engine, args.rest[0]);
      const message = args.rest.slice(1).join(' ').trim();
      if (!project || !message) {
        if (!message) console.error(USAGE);
        return 1;
      }
      engine.store.relay.add({ projectId: project.id, kind: 'you', text: message });
      return run(engine, project.id, false);
    }
    case 'check': {
      const project = find(engine, args.rest[0]);
      return project ? run(engine, project.id, true) : 1;
    }
    case 'show': {
      const project = find(engine, args.rest[0]);
      if (!project) return 1;
      console.log(`${bold(project.name)} ${dim(`· ${project.integrationBranch}`)}`);
      for (const m of engine.store.relay.list(project.id)) print(m);
      return 0;
    }
    case 'list': {
      const relays = engine.store.projects.list().filter((p) => p.mode === 'relay');
      if (!relays.length)
        console.log(dim('No relays yet. Start one: plenum relay new <repo> "..."'));
      for (const p of relays) {
        const who = p.relay?.order.map((s) => seatLabel(s)).join(' → ') ?? '';
        console.log(`${shortId(p.id)}  ${bold(p.name)}  ${dim(who)}`);
      }
      return 0;
    }
    default:
      console.error(USAGE);
      return 1;
  }
}

function checker(value: string): 'auto' | Seat | null {
  if (value === 'off') return null;
  if (value === 'auto') return 'auto';
  return parseSeat(value);
}

function find(engine: Engine, id: string | undefined) {
  const project = id ? engine.store.projects.find(id) : undefined;
  if (!project || project.mode !== 'relay') {
    console.error(id ? `No relay found for "${id}". See: plenum relay list` : USAGE);
    return undefined;
  }
  return project;
}

/** One run: whatever is waiting gets done (and checked, when asked), printed as it happens. */
async function run(engine: Engine, projectId: string, check: boolean): Promise<number> {
  const project = engine.store.projects.get(projectId)!;
  const controller = new AbortController();
  const onSigint = () => {
    console.log(dim('\nStopping…'));
    engine.store.projects.setStatus(projectId, 'stopped', 'Stopped by you');
    controller.abort();
  };
  process.on('SIGINT', onSigint);
  const relay = new Relay(engine, projectId, projectWorkspace(engine.home, project), {
    governor: storeGovernor(engine.store),
    onEvent: (e) => {
      if (e.kind === 'agent' || e.kind === 'review') console.log(dim(`  ${e.message}`));
    },
    onMessage: (m) => {
      if (m.kind !== 'you') print(m);
    },
  });
  try {
    const outcome = await relay.run({ signal: controller.signal, check });
    console.log(
      dim(
        `\n${outcome.reason} · plenum relay send ${shortId(projectId)} "..." · to take the work: git merge ${project.integrationBranch}`,
      ),
    );
    return outcome.kind === 'error' ? 1 : 0;
  } finally {
    process.off('SIGINT', onSigint);
  }
}

function print(m: RelayMessage): void {
  const who = m.provider ? seatLabel({ provider: m.provider }) : '';
  switch (m.kind) {
    case 'you':
      console.log(`\n${bold('You')}: ${m.text}`);
      break;
    case 'ai':
      console.log(`\n${bold(who)}: ${m.text}`);
      break;
    case 'handover':
      console.log(paint('yellow', `\n── ${m.text} ──`));
      break;
    case 'tests':
      console.log(paint((m.data as { ok?: boolean } | null)?.ok ? 'green' : 'red', `  ${m.text}`));
      break;
    case 'error':
      console.log(paint('red', `\n${m.text}`));
      break;
    case 'checker': {
      const d = (m.data ?? {}) as { notes?: RelayNote[]; verdict?: string };
      console.log(
        `\n${bold(`Checker${who ? ` (${who})` : ''}`)}: ${m.text}${d.verdict ? ` ${dim(d.verdict)}` : ''}`,
      );
      for (const n of d.notes ?? []) {
        console.log(
          `  ${n.severity === 'must' ? paint('red', 'must') : n.severity}  ${n.where ? dim(n.where) + ' ' : ''}${n.text}`,
        );
      }
      break;
    }
  }
}
