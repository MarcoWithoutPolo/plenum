import { randomBytes } from 'node:crypto';
import { basename, resolve } from 'node:path';
import type { Permissions, Project, RelayOptions, Seat } from '@plenum/shared';
import { defaultRouting, quickTask } from '../brain/projects.js';
import type { Store } from '../store/store.js';
import { currentBranch, isRepo, repoRoot } from '../workspace/git.js';
import { detectTestCommand } from '../workspace/setup.js';
import { defaultRelayOptions } from './relay.js';

export interface CreateRelayInput {
  repoPath: string;
  /** Your first message: what the relay is about. */
  message: string;
  name?: string;
  /** Who works, in order; defaults to your team's builders. */
  order?: Seat[];
  checker?: RelayOptions['checker'];
  tests?: boolean;
  goBack?: boolean;
  permissions?: Permissions;
  testCommand?: string;
  outOfScope?: string[];
}

/**
 * A new relay (1.5): a folder, a first message and who works. It gets its own branch
 * (plenum/relay-…), so your branch and files are left alone until you apply its work.
 */
export async function createRelay(
  store: Store,
  ready: Seat[],
  input: CreateRelayInput,
): Promise<Project> {
  const path = resolve(input.repoPath);
  if (!(await isRepo(path))) {
    throw new Error(`${path} is not a git repository. Run "git init" there and commit once first.`);
  }
  const root = await repoRoot(path);
  const base = await currentBranch(root);
  if (base === 'HEAD')
    throw new Error('The repository has no commits yet (or a detached HEAD). Commit once first.');
  const message = input.message.trim();
  if (!message) throw new Error('A relay starts with a message: say what you want done.');

  const routing = defaultRouting(ready);
  const order = input.order?.length ? input.order : routing.builder;
  if (!order.length) throw new Error('No signed-in AI can do the work. Run: plenum doctor');
  const name = input.name?.trim() || quickTask(message).title || basename(root);
  const options: RelayOptions = {
    ...defaultRelayOptions(order),
    ...(input.checker !== undefined && { checker: input.checker }),
    ...(input.tests !== undefined && { tests: input.tests }),
    ...(input.goBack !== undefined && { goBack: input.goBack }),
  };
  const test = input.testCommand?.trim() || detectTestCommand(root)?.command || null;
  const project = store.projects.create({
    name,
    repoPath: root,
    goal: message,
    testCommand: test,
    baseBranch: base,
    integrationBranch: relayBranch(name),
    routing: {
      planner: routing.planner.length ? routing.planner : order,
      builder: order,
      reviewer: routing.reviewer.length ? routing.reviewer : order,
    },
    maxParallel: 1,
    ...(input.permissions && { permissions: input.permissions }),
    ...(input.outOfScope && { outOfScope: input.outOfScope }),
    mode: 'relay',
    relay: options,
  });
  store.relay.add({ projectId: project.id, kind: 'you', text: message });
  return project;
}

/** "plenum/relay-landing-page-3fa1": its own branch, readable and unique. */
export function relayBranch(name: string): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
      .replace(/-+$/, '') || 'work';
  return `plenum/relay-${slug}-${randomBytes(2).toString('hex')}`;
}
