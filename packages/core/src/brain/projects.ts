import { basename, resolve } from 'node:path';
import type {
  Targets,
  AskPolicy,
  GitHubLink,
  Permissions,
  Project,
  RetryStrategy,
  Routing,
  Seat,
} from '@plenum/shared';
import { matchesPreset, preferred, PRESETS, type Preset } from '@plenum/shared';
import type { Store } from '../store/store.js';
import { currentBranch, isRepo, repoRoot } from '../workspace/git.js';

/**
 * Which provider does each job by default, best first (the registry's preference). Only
 * signed-in providers are kept. The brain adjusts this order from measured reliability, quota
 * and speed (governor/rank.ts).
 */
export function defaultRouting(ready: Seat[]): Routing {
  const order = (role: keyof Routing) =>
    preferred(role).flatMap((p) => ready.filter((s) => s.provider === p));
  return { planner: order('planner'), builder: order('builder'), reviewer: order('reviewer') };
}

export interface CreateProjectInput {
  repoPath: string;
  goal: string;
  name?: string;
  doneWhen?: string;
  testCommand?: string;
  routing?: Partial<Routing>;
  maxAttempts?: number;
  /** Lanes: how many tasks may build at once (1 to 4). */
  maxParallel?: number;
  /** An AI that can see reviews the screenshots too (web projects). On unless set to false. */
  visualReview?: boolean;
  /** Reorder the team from measured speed, reliability and quota. On unless set to false. */
  adaptiveTeam?: boolean;
  /** Reviewers at their lightest thinking level ("light") or as set in the team ("same"). */
  reviewEffort?: Project['reviewEffort'];
  retryStrategy?: RetryStrategy;
  askPolicy?: AskPolicy;
  permissions?: Permissions;
  designDirection?: string;
  draft?: boolean;
  github?: GitHubLink | null;
  /**
   * A preset (1.1): its settings fill whatever isn't given here, and the project remembers it.
   * Settings given here as well make it Custom.
   */
  preset?: Preset;
  /** A quick task (1.1): one task, the goal itself; the planner never runs. */
  quick?: boolean;
  /**
   * Start at once (1.1): the run begins with Clarify, its questions go to the Inbox and its draft
   * tasks are queued, instead of a questions step before Start.
   */
  clarifyInRun?: boolean;
  /** 1.2: what it's made for, when you chose it; and what's out of scope. */
  targets?: Targets;
  outOfScope?: string[];
}

/** Validate the repo and register a project. The repo's own checkout is left alone. */
export async function createProject(
  store: Store,
  ready: Seat[],
  input: CreateProjectInput,
): Promise<Project> {
  const path = resolve(input.repoPath);
  if (!(await isRepo(path))) {
    throw new Error(`${path} is not a git repository. Run "git init" there and commit once first.`);
  }
  const root = await repoRoot(path);
  const base = await currentBranch(root);
  if (base === 'HEAD')
    throw new Error('The repository has no commits yet (or a detached HEAD). Commit once first.');
  if (!input.goal.trim()) throw new Error('A project needs a goal.');

  const routing = { ...defaultRouting(ready), ...input.routing };
  for (const role of ['planner', 'builder', 'reviewer'] as const) {
    if (routing[role].length === 0)
      throw new Error(`No signed-in provider can be the ${role}. Run: plenum doctor`);
  }
  const preset = input.preset ? PRESETS[input.preset] : undefined;
  const custom =
    preset &&
    !matchesPreset(input.preset!, {
      reviewEffort: input.reviewEffort ?? preset.reviewEffort,
      visualReview: input.visualReview ?? preset.visualReview,
      askPolicy: input.askPolicy ?? preset.askPolicy,
      maxParallel: input.maxParallel ?? preset.maxParallel,
      maxAttempts: input.maxAttempts ?? preset.maxAttempts,
      retryStrategy: input.retryStrategy ?? preset.retryStrategy,
    });
  const project = store.projects.create({
    ...(preset && {
      reviewEffort: preset.reviewEffort,
      visualReview: preset.visualReview,
      askPolicy: preset.askPolicy,
      maxParallel: preset.maxParallel,
      maxAttempts: preset.maxAttempts,
      retryStrategy: preset.retryStrategy,
    }),
    preset: custom ? null : (input.preset ?? null),
    ...(input.quick && { quick: true }),
    ...(input.clarifyInRun && !input.quick && { clarifyPending: true }),
    ...(input.targets && { targets: input.targets }),
    ...(input.outOfScope && { outOfScope: input.outOfScope }),
    name: input.name?.trim() || basename(root),
    repoPath: root,
    goal: input.goal.trim(),
    doneWhen: input.doneWhen?.trim() || null,
    testCommand: input.testCommand?.trim() || null,
    baseBranch: base,
    routing,
    ...(input.maxAttempts !== undefined && { maxAttempts: input.maxAttempts }),
    ...(input.maxParallel !== undefined && { maxParallel: input.maxParallel }),
    ...(input.visualReview !== undefined && { visualReview: input.visualReview }),
    ...(input.reviewEffort && { reviewEffort: input.reviewEffort }),
    ...(input.adaptiveTeam !== undefined && { adaptiveTeam: input.adaptiveTeam }),
    ...(input.retryStrategy && { retryStrategy: input.retryStrategy }),
    ...(input.askPolicy && { askPolicy: input.askPolicy }),
    ...(input.permissions && { permissions: input.permissions }),
    ...(input.designDirection?.trim() && { designDirection: input.designDirection.trim() }),
    ...(input.draft && { draft: true }),
    ...(input.github && { github: input.github }),
  });
  // A quick task is the goal itself, queued at once: the brain builds queued work before it
  // would ever plan, and a quick project never plans.
  if (input.quick) store.projects.addTasks(project.id, [quickTask(project.goal)]);
  return project;
}

/** A quick task's one task: a short title from the goal, and the goal as its spec. */
export function quickTask(goal: string): { title: string; spec: string } {
  const line = goal
    .split('\n')[0]!
    .trim()
    .replace(/[.!]+$/, '');
  const title = line.length > 70 ? `${line.slice(0, 67).replace(/\s+\S*$/, '')}…` : line;
  return { title: title || 'Quick task', spec: goal };
}
