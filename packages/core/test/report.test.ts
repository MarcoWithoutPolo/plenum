import { describe, expect, it, vi } from 'vitest';
import { Store, estimateRun, projectMarkdown, projectReport } from '../src/index.js';

const routing = { planner: [], builder: [], reviewer: [] };
const result = (durationMs: number) => ({
  ok: true,
  rateLimited: undefined,
  usage: { inputTokens: 1000, outputTokens: 200, cachedTokens: 0 },
  durationMs,
  model: undefined,
  engine: undefined,
});

/** A finished project: two tasks merged after one test failure, an assumption, 10 min long. */
function finished(store: Store, name: string, minutes = 10) {
  const p = store.projects.create({ name, repoPath: '/r', goal: 'g', baseBranch: 'main', routing });
  const [a, b] = store.projects.addTasks(p.id, [
    { title: 'One', spec: 's' },
    { title: 'Two', spec: 's' },
  ]);
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  store.projects.log({ projectId: p.id, kind: 'start', message: 'Started' });
  store.usage.record({
    seat: { provider: 'claude' },
    role: 'planner',
    source: 'project',
    refId: p.id,
    result: result(30_000) as never,
  });
  store.usage.record({
    seat: { provider: 'codex' },
    role: 'builder',
    source: 'project',
    refId: p.id,
    taskId: a!.id,
    result: result(120_000) as never,
  });
  store.projects.log({
    projectId: p.id,
    taskId: a!.id,
    kind: 'retry',
    message: 'Sent back (1/3): tests failed',
    data: { kind: 'tests', counted: true },
  });
  store.decisions.add({
    projectId: p.id,
    kind: 'assumption',
    question: 'Which greeting?',
    answer: 'Hello',
    source: 'agent',
    taskId: a!.id,
  });
  store.projects.updateTask(a!.id, { status: 'merged', actualLines: 40 });
  store.projects.updateTask(b!.id, { status: 'merged', actualLines: 20 });
  vi.setSystemTime(new Date(Date.parse('2026-12-01T10:00:00Z') + minutes * 60_000));
  store.projects.log({ projectId: p.id, kind: 'done', message: 'Goal met' });
  store.projects.setStatus(p.id, 'done', 'Goal met');
  return p;
}

describe('the run report (1.4)', () => {
  it('says what it made, what it decided, what it cost each AI and what got in the way', () => {
    vi.useFakeTimers();
    try {
      const store = new Store(':memory:');
      const p = finished(store, 'Greeter');
      const r = projectReport(store, p.id);
      expect(r.tasks).toEqual({ merged: 2, failed: 0, skipped: 0, open: 0 });
      expect(r.lines).toBe(60);
      expect(r.endedAt! - r.startedAt!).toBe(10 * 60_000);
      expect(r.ais.map((a) => [a.provider, a.runs, a.roles])).toEqual([
        ['claude', 1, { planner: 1 }],
        ['codex', 1, { builder: 1 }],
      ]);
      expect(r.decisions).toEqual([
        { question: 'Which greeting?', answer: 'Hello', assumed: true, task: 'One' },
      ]);
      expect(r.retries).toEqual([{ kind: 'tests', count: 1 }]);
      const md = projectMarkdown(store, p.id);
      expect(md).toContain('## Report');
      expect(md).toContain('2 merged, 0 failed, 0 skipped in 10 min; 60 lines changed.');
      expect(md).toContain('Sent back: 1 for tests.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('estimates only with three finished projects, as a range from time per task', () => {
    vi.useFakeTimers();
    try {
      const store = new Store(':memory:');
      const next = store.projects.create({
        name: 'Next',
        repoPath: '/r',
        goal: 'g',
        baseBranch: 'main',
        routing,
      });
      store.projects.addTasks(
        next.id,
        [1, 2, 3, 4].map((n) => ({ title: `T${n}`, spec: 's' })),
      );
      finished(store, 'A', 10);
      finished(store, 'B', 20);
      expect(estimateRun(store, store.projects.get(next.id)!)).toBeUndefined();
      finished(store, 'C', 30);
      // 5, 10 and 15 min per task; four tasks planned.
      expect(estimateRun(store, store.projects.get(next.id)!)).toEqual({
        low: 4 * 10 * 60_000,
        high: 4 * 15 * 60_000,
        basis: 3,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
