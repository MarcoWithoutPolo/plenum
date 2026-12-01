import type { FailureKind, Project, ProviderId, Role } from '@plenum/shared';
import type { Store } from './store/store.js';

/**
 * The run report (1.4): what a project produced, what was decided for you, what it cost each AI,
 * and what got in the way. Built only from what Plenum already records (the event log, the agent
 * runs, tasks and decisions); nothing new is collected.
 */
export interface ProjectReport {
  startedAt: number | null;
  /** When it finished or stopped; null while it runs. */
  endedAt: number | null;
  tasks: { merged: number; failed: number; skipped: number; open: number };
  /** Lines changed by merged tasks. */
  lines: number;
  ais: {
    provider: ProviderId;
    runs: number;
    roles: Partial<Record<Role, number>>;
    durationMs: number;
    inputTokens: number;
    outputTokens: number;
  }[];
  decisions: { question: string; answer: string; assumed: boolean; task: string | null }[];
  /** Attempts that went back to the builder, by why. */
  retries: { kind: FailureKind; count: number }[];
  questions: number;
}

const ENDS = new Set(['done', 'stop']);

export function projectReport(store: Store, projectId: string): ProjectReport {
  const project = store.projects.get(projectId);
  if (!project) throw new Error(`No such project: ${projectId}`);
  const events = store.projects.events(project.id, { limit: 100_000 });
  const started = events.find((e) => e.kind === 'start')?.at ?? events[0]?.at ?? null;
  const last = [...events].reverse().find((e) => ENDS.has(e.kind));
  const finished = ['done', 'stopped', 'paused', 'idle', 'needs_you'].includes(project.status);
  const tasks = store.projects.listTasks(project.id).filter((t) => t.status !== 'replaced');
  const titles = new Map(tasks.map((t) => [t.id, t.title]));

  const ais = new Map<ProviderId, ProjectReport['ais'][number]>();
  for (const run of store.usage.forProject(project.id)) {
    const a = ais.get(run.provider) ?? {
      provider: run.provider,
      runs: 0,
      roles: {},
      durationMs: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
    a.runs++;
    a.roles[run.role] = (a.roles[run.role] ?? 0) + 1;
    a.durationMs += run.durationMs;
    a.inputTokens += run.inputTokens;
    a.outputTokens += run.outputTokens;
    ais.set(run.provider, a);
  }

  const retries = new Map<FailureKind, number>();
  for (const e of events) {
    if (e.kind !== 'retry' && e.kind !== 'fail') continue;
    const kind = (e.data as { kind?: FailureKind } | null)?.kind;
    if (kind) retries.set(kind, (retries.get(kind) ?? 0) + 1);
  }

  return {
    startedAt: started,
    endedAt: finished ? (last?.at ?? events.at(-1)?.at ?? null) : null,
    tasks: {
      merged: tasks.filter((t) => t.status === 'merged').length,
      failed: tasks.filter((t) => t.status === 'failed').length,
      skipped: tasks.filter((t) => t.status === 'skipped').length,
      open: tasks.filter((t) => !['merged', 'failed', 'skipped'].includes(t.status)).length,
    },
    lines: tasks.reduce((n, t) => n + (t.status === 'merged' ? (t.actualLines ?? 0) : 0), 0),
    ais: [...ais.values()].sort((a, b) => b.runs - a.runs),
    decisions: store.decisions.list(project.id, { status: 'active' }).map((d) => ({
      question: d.question,
      answer: d.answer,
      assumed: d.kind === 'assumption',
      task: d.taskId ? (titles.get(d.taskId) ?? null) : null,
    })),
    retries: [...retries]
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => b.count - a.count),
    questions: store.projects.approvals(project.id).filter((a) => a.kind === 'question').length,
  };
}

/** The report as Markdown, for the project's export. */
export function reportMarkdown(r: ProjectReport): string[] {
  const took = r.startedAt && r.endedAt ? ` in ${duration(r.endedAt - r.startedAt)}` : '';
  const lines = [
    '## Report',
    '',
    `${r.tasks.merged} merged, ${r.tasks.failed} failed, ${r.tasks.skipped} skipped${r.tasks.open ? `, ${r.tasks.open} open` : ''}${took}; ${r.lines} lines changed.`,
    '',
  ];
  if (r.ais.length) {
    lines.push('| AI | Requests | Time | Tokens in / out |', '|---|---|---|---|');
    for (const a of r.ais)
      lines.push(
        `| ${a.provider} | ${a.runs} (${Object.entries(a.roles)
          .map(([role, n]) => `${n} ${role}`)
          .join(', ')}) | ${duration(a.durationMs)} | ${a.inputTokens} / ${a.outputTokens} |`,
      );
    lines.push('');
  }
  if (r.retries.length)
    lines.push(
      `Sent back: ${r.retries.map((x) => `${x.count} for ${x.kind.replace('_', ' ')}`).join(', ')}.`,
      '',
    );
  return lines;
}

/** "45 s", "12 min", "2 h 5 min". */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/**
 * How long a project should take (1.4), from your own finished projects: the time per merged
 * task (median and upper quartile), times the tasks planned (or the usual count). Undefined
 * without at least three finished projects to go by.
 */
export function estimateRun(
  store: Store,
  project: Project,
): { low: number; high: number; basis: number } | undefined {
  const finished = store.projects.list().filter((p) => p.id !== project.id && p.status === 'done');
  const perTask: number[] = [];
  const counts: number[] = [];
  for (const p of finished) {
    const r = projectReport(store, p.id);
    if (!r.startedAt || !r.endedAt || r.tasks.merged === 0) continue;
    perTask.push((r.endedAt - r.startedAt) / r.tasks.merged);
    counts.push(r.tasks.merged);
  }
  if (perTask.length < 3) return undefined;
  const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
  const at = (xs: number[], q: number) =>
    sorted(xs)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;
  const planned = store.projects
    .listTasks(project.id)
    .filter((t) => !['merged', 'failed', 'skipped', 'replaced'].includes(t.status)).length;
  const tasks = project.quick ? 1 : planned || at(counts, 0.5);
  return { low: at(perTask, 0.5) * tasks, high: at(perTask, 0.75) * tasks, basis: perTask.length };
}
