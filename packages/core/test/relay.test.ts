import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RelayMessage, RelayNote, RunRequest } from '../src/index.js';
import {
  BrainManager,
  FakeAdapter,
  Store,
  adapterMap,
  checkedSinceYourRequest,
  chooseChecker,
  createRelay,
  nextSeats,
  notesMessage,
  parseNotes,
  pendingRequest,
  relayBranch,
  relayPrompt,
  splitProgress,
} from '../src/index.js';

const cleanup: string[] = [];
afterEach(() => {
  for (const d of cleanup.splice(0))
    rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
const temp = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(d);
  return d;
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=t@example.com',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  ).trim();

function repo(): string {
  const r = temp('plenum-relay-repo-');
  git(r, 'init', '-q', '-b', 'main');
  writeFileSync(join(r, 'README.md'), '# demo\n');
  git(r, 'add', '-A');
  git(r, 'commit', '-q', '-m', 'init');
  return r;
}

async function until(check: () => boolean, ms = 20_000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}

const PROGRESS_DONE = '\n\nPROGRESS\n- [x] Write the page\n- [x] Add the menu';
const msg = (m: Partial<RelayMessage> & Pick<RelayMessage, 'id' | 'kind'>): RelayMessage => ({
  projectId: 'p',
  provider: null,
  model: null,
  text: '',
  data: null,
  checkpoint: null,
  rewound: false,
  at: 0,
  ...m,
});

describe('relay pieces', () => {
  it('splits the PROGRESS checklist off an answer', () => {
    const r = splitProgress('Made the page.\n\nPROGRESS\n- [x] Page\n- [ ] Menu\n');
    expect(r.text).toBe('Made the page.');
    expect(r.progress).toEqual([
      { text: 'Page', done: true },
      { text: 'Menu', done: false },
    ]);
    expect(splitProgress('No checklist here.').progress).toBeNull();
  });

  it('goes back to the first choice when the current one runs out, else round the order', () => {
    const order = [
      { provider: 'claude' as const },
      { provider: 'codex' as const },
      { provider: 'gemini' as const },
    ];
    expect(nextSeats(order, order[1]!, true).map((s) => s.provider)).toEqual(['claude', 'gemini']);
    expect(nextSeats(order, order[1]!, false).map((s) => s.provider)).toEqual(['gemini', 'claude']);
    expect(nextSeats(order, order[0]!, true).map((s) => s.provider)).toEqual(['codex', 'gemini']);
  });

  it('finds the request waiting for an answer', () => {
    expect(pendingRequest([msg({ id: 1, kind: 'you', text: 'a' })])?.text).toBe('a');
    expect(
      pendingRequest([
        msg({ id: 1, kind: 'you', text: 'a' }),
        msg({ id: 2, kind: 'ai', text: 'ok' }),
      ]),
    ).toBeUndefined();
    // A handover in between doesn't answer it.
    expect(
      pendingRequest([msg({ id: 1, kind: 'you', text: 'a' }), msg({ id: 2, kind: 'handover' })])
        ?.text,
    ).toBe('a');
  });

  it('briefs the next AI: what was cut off, the checklist, the files, check first', () => {
    const prompt = relayPrompt({
      project: { outOfScope: ['No login'] },
      messages: [msg({ id: 1, kind: 'you', text: 'Make a landing page' })],
      progress: [
        { text: 'Write the page', done: true },
        { text: 'Add the menu', done: false },
      ],
      request: 'Make a landing page',
      files: ['index.html'],
      resumed: false,
      handover: {
        from: { provider: 'claude' },
        reason: 'Claude ran out of usage',
        steps: ['Created index.html'],
      },
    });
    expect(prompt).toContain('taking over work that Claude was doing');
    expect(prompt).toContain('FIRST: check what its last steps actually did');
    expect(prompt).toContain('- [ ] Add the menu');
    expect(prompt).toContain('- Created index.html');
    expect(prompt).toContain('- index.html');
    expect(prompt).toContain('No login');
    expect(prompt).toContain('PROGRESS');
    // A resumed session gets only the request and the rules.
    const resumed = relayPrompt({
      project: { outOfScope: [] },
      messages: [],
      progress: [],
      request: 'Now the footer',
      files: [],
      resumed: true,
    });
    expect(resumed).not.toContain('CHECKLIST SO FAR');
    expect(resumed).toContain('Now the footer');
  });

  it('reads the checker notes, most important first, and words the ones you send', () => {
    const parsed = parseNotes(
      '{"verdict":"Mostly right","notes":[{"severity":"small","where":"a.css:1","text":"Odd spacing","fix":"Use 8px"},{"severity":"must","where":"menu.js:4","text":"Crashes on empty menu","fix":"Guard it"}]}',
    )!;
    expect(parsed.verdict).toBe('Mostly right');
    expect(parsed.notes.map((n) => n.severity)).toEqual(['must', 'small']);
    expect(parsed.notes.every((n) => n.state === 'open')).toBe(true);
    expect(notesMessage([parsed.notes[0]!])).toContain(
      'Must fix (menu.js:4): Crashes on empty menu',
    );
    expect(parseNotes('not json')).toBeUndefined();
  });

  it('picks a checker from another company than the one that did the work', () => {
    const ready = [{ provider: 'claude' as const }, { provider: 'codex' as const }];
    const worked = [msg({ id: 1, kind: 'ai', provider: 'claude' })];
    expect(chooseChecker('auto', ready, worked)[0]!.provider).toBe('codex');
    expect(chooseChecker({ provider: 'claude' }, ready, worked)[0]!.provider).toBe('claude');
  });

  it('checks by itself once per request you wrote, not after the fix of its own notes', () => {
    expect(checkedSinceYourRequest([msg({ id: 1, kind: 'you' }), msg({ id: 2, kind: 'ai' })])).toBe(
      false,
    );
    expect(
      checkedSinceYourRequest([
        msg({ id: 1, kind: 'you' }),
        msg({ id: 2, kind: 'checker' }),
        msg({ id: 3, kind: 'you', data: { fromNotes: 2 } }),
        msg({ id: 4, kind: 'ai' }),
      ]),
    ).toBe(true);
    expect(
      checkedSinceYourRequest([
        msg({ id: 1, kind: 'you' }),
        msg({ id: 2, kind: 'checker' }),
        msg({ id: 3, kind: 'you' }),
      ]),
    ).toBe(false);
  });

  it('names each relay branch uniquely', () => {
    const a = relayBranch('Landing page for the bakery!');
    expect(a).toMatch(/^plenum\/relay-landing-page-for-the-bakery-[0-9a-f]{4}$/);
    expect(relayBranch('Landing page for the bakery!')).not.toBe(a);
  });
});

describe('a relay run', () => {
  async function setup(opts: { claudeLimitFirst?: boolean; resume?: boolean } = {}) {
    const r = repo();
    const home = temp('plenum-relay-home-');
    const store = new Store(':memory:');
    let claudeRuns = 0;
    const claude = new FakeAdapter(
      {
        reply: (req) =>
          req.role === 'reviewer'
            ? '{"verdict":"ok","notes":[]}'
            : `Wrote the page.${PROGRESS_DONE}`,
        act: (req: RunRequest) => {
          if (req.role === 'builder')
            writeFileSync(join(req.cwd, 'index.html'), '<h1>Bakery</h1>\n');
        },
        beforeLimit: (req: RunRequest) => {
          writeFileSync(join(req.cwd, 'index.html'), '<h1>Bakery</h1>\n');
          return ['index.html'];
        },
        limitWhen: () =>
          opts.claudeLimitFirst && claudeRuns++ === 0
            ? { message: "You've hit your usage limit.", resetsAt: Date.now() + 3_600_000 }
            : undefined,
      },
      { id: 'claude', resume: opts.resume ?? false },
    );
    const codex = new FakeAdapter(
      {
        reply: (req) =>
          req.role === 'reviewer'
            ? '{"verdict":"Close","notes":[{"severity":"must","where":"menu.html:1","text":"The menu has no prices","fix":"Add them"}]}'
            : `Added the menu.${PROGRESS_DONE}`,
        act: (req: RunRequest) => {
          if (req.role === 'builder') writeFileSync(join(req.cwd, 'menu.html'), '<ul>Bread</ul>\n');
        },
      },
      { id: 'codex' },
    );
    const ctx = { store, adapters: adapterMap([claude, codex]), cwd: home };
    const project = await createRelay(store, [{ provider: 'claude' }, { provider: 'codex' }], {
      repoPath: r,
      message: 'Make a landing page with a menu',
      order: [{ provider: 'claude' }, { provider: 'codex' }],
      checker: null,
      tests: false,
    });
    const manager = new BrainManager(ctx, home);
    return { repo: r, home, store, claude, codex, project, manager };
  }
  const settled = async (s: Awaited<ReturnType<typeof setup>>) => {
    await until(() => !s.manager.isRunning(s.project.id));
  };
  const branchFile = (s: Awaited<ReturnType<typeof setup>>, file: string) =>
    git(s.repo, 'show', `${s.store.projects.get(s.project.id)!.integrationBranch}:${file}`);

  it('answers on its own branch, leaves your branch alone, and keeps a checkpoint', async () => {
    const s = await setup();
    s.manager.start(s.project.id);
    await settled(s);
    const thread = s.store.relay.list(s.project.id);
    expect(thread.map((m) => m.kind)).toEqual(['you', 'ai']);
    expect(thread[1]!.text).toBe('Wrote the page.');
    expect(thread[1]!.checkpoint).toMatch(/^[0-9a-f]{40}$/);
    expect(branchFile(s, 'index.html')).toContain('Bakery');
    expect(existsSync(join(s.repo, 'index.html'))).toBe(false);
    const p = s.store.projects.get(s.project.id)!;
    expect(p.status).toBe('idle');
    expect(p.relay!.progress.every((x) => x.done)).toBe(true);
  });

  it('when the AI runs out mid-work, the next carries on from the brief', async () => {
    const s = await setup({ claudeLimitFirst: true });
    s.manager.start(s.project.id);
    await settled(s);
    const thread = s.store.relay.list(s.project.id);
    expect(thread.map((m) => m.kind)).toEqual(['you', 'handover', 'ai']);
    expect(thread[1]!.text).toContain('Codex carries on');
    expect(thread[2]!.provider).toBe('codex');
    const prompt = s.codex.requests.at(-1)!.prompt;
    expect(prompt).toContain('taking over work that Claude was doing');
    expect(prompt).toContain('Created index.html');
    // Claude's half-done file is still there, Codex's is added on top.
    expect(branchFile(s, 'index.html')).toContain('Bakery');
    expect(branchFile(s, 'menu.html')).toContain('Bread');
    expect(s.store.projects.get(s.project.id)!.relay!.current?.provider).toBe('codex');
  });

  it("resumes the same AI's session with a short prompt, and drops it on a switch", async () => {
    const s = await setup({ resume: true });
    s.manager.start(s.project.id);
    await settled(s);
    s.manager.relaySend(s.project.id, 'Now add a footer');
    await settled(s);
    const second = s.claude.requests.filter((r) => r.role === 'builder')[1]!;
    expect(second.sessionId).toBeTruthy();
    expect(second.prompt).not.toContain('CHECKLIST SO FAR');
    s.manager.relayOptions(s.project.id, { current: { provider: 'codex' } });
    s.manager.relaySend(s.project.id, 'And the hours');
    await settled(s);
    const kinds = s.store.relay.list(s.project.id).map((m) => m.kind);
    expect(kinds.slice(-3)).toEqual(['handover', 'you', 'ai']);
    expect(s.codex.requests.at(-1)!.prompt).toContain('THE CONVERSATION SO FAR');
  });

  it('a switch you make while a turn runs takes the next turn', async () => {
    const s = await setup();
    s.manager.start(s.project.id);
    s.manager.relayOptions(s.project.id, { current: { provider: 'codex' } });
    await settled(s);
    expect(s.store.projects.get(s.project.id)!.relay!.current?.provider).toBe('codex');
    s.manager.relaySend(s.project.id, 'Add the menu');
    await settled(s);
    expect(s.store.relay.list(s.project.id).at(-1)!.provider).toBe('codex');
  });

  it('the checker sweeps the change, and only the notes you pick go back', async () => {
    const s = await setup();
    s.manager.start(s.project.id);
    await settled(s);
    s.manager.relayCheck(s.project.id);
    await settled(s);
    const checker = s.store.relay.list(s.project.id).at(-1)!;
    expect(checker.kind).toBe('checker');
    expect(checker.provider).toBe('codex');
    expect(s.codex.requests.at(-1)!.readOnly).toBe(true);
    const notes = (checker.data as { notes: RelayNote[] }).notes;
    expect(notes[0]!.text).toBe('The menu has no prices');
    s.manager.relaySendNotes(s.project.id, checker.id, [
      { id: notes[0]!.id, text: 'Add prices to the menu' },
    ]);
    await settled(s);
    const thread = s.store.relay.list(s.project.id);
    const sent = thread.find((m) => m.kind === 'you' && m.text.includes('Add prices to the menu'));
    expect(sent).toBeTruthy();
    expect(
      (thread.find((m) => m.id === checker.id)!.data as { notes: RelayNote[] }).notes[0]!.state,
    ).toBe('sent');
    expect(thread.at(-1)!.kind).toBe('ai');
  });

  it('rewinds the branch and the thread to an earlier step', async () => {
    const s = await setup();
    s.manager.start(s.project.id);
    await settled(s);
    const first = s.store.relay.list(s.project.id).at(-1)!;
    s.manager.relayOptions(s.project.id, { current: { provider: 'codex' } });
    s.manager.relaySend(s.project.id, 'Add the menu');
    await settled(s);
    expect(branchFile(s, 'menu.html')).toContain('Bread');
    await s.manager.relayRewind(s.project.id, first.id);
    const p = s.store.projects.get(s.project.id)!;
    expect(() => git(s.repo, 'show', `${p.integrationBranch}:menu.html`)).toThrow();
    expect(
      s.store.relay
        .list(s.project.id)
        .filter((m) => m.id > first.id)
        .every((m) => m.rewound),
    ).toBe(true);
    expect(p.relay!.session).toBeNull();
  });

  it('checks by itself once the checklist is done, and failed tests reach the next turn', async () => {
    const s = await setup();
    s.store.projects.update(s.project.id, {
      testCommand: 'node -e "process.exit(1)"',
      relay: { ...s.store.projects.get(s.project.id)!.relay!, checker: 'auto', tests: true },
    });
    s.manager.start(s.project.id);
    await settled(s);
    const kinds = s.store.relay.list(s.project.id).map((m) => m.kind);
    expect(kinds).toEqual(['you', 'ai', 'tests', 'checker']);
    const tests = s.store.relay.list(s.project.id)[2]!;
    expect((tests.data as { ok: boolean }).ok).toBe(false);
    s.manager.relaySend(s.project.id, 'Fix the tests');
    await settled(s);
    const last = s.claude.requests.filter((r) => r.role === 'builder').at(-1)!;
    expect(last.prompt).toContain('THE LAST TEST RUN FAILED');
  });

  it('exports as Markdown with its thread', async () => {
    const s = await setup();
    s.manager.start(s.project.id);
    await settled(s);
    const { projectMarkdown } = await import('../src/index.js');
    const md = projectMarkdown(s.store, s.project.id);
    expect(md).toContain('## Thread');
    expect(md).toContain('**You:** Make a landing page with a menu');
    expect(md).toContain('**Claude:** Wrote the page.');
    expect(md).not.toContain('## Tasks');
  });

  it('Apply asks to merge the relay branch into yours', async () => {
    const s = await setup();
    await expect(s.manager.relayApply(s.project.id)).rejects.toThrow(/Nothing to apply/);
    s.manager.start(s.project.id);
    await settled(s);
    const approval = await s.manager.relayApply(s.project.id);
    expect(approval.kind).toBe('merge_base');
    expect(approval.summary).toMatch(/Merge plenum\/relay-.* into main/);
    expect(readFileSync(join(s.repo, 'README.md'), 'utf8')).toBe('# demo\n');
  });
});

describe('lanes carry on after a limit (1.5)', () => {
  it("keeps the builder's work so far, and the next builder continues from it", async () => {
    const r = repo();
    const home = temp('plenum-relay-home-');
    const store = new Store(':memory:');
    let codexRuns = 0;
    const codex = new FakeAdapter(
      {
        reply: 'built',
        beforeLimit: (req) => {
          writeFileSync(join(req.cwd, 'half.txt'), 'half\n');
          return ['half.txt'];
        },
        limitWhen: (req) =>
          req.role === 'builder' && codexRuns++ === 0
            ? { message: "You've hit your usage limit.", resetsAt: Date.now() + 3_600_000 }
            : undefined,
      },
      { id: 'codex' },
    );
    const claude = new FakeAdapter(
      {
        reply: (req) =>
          req.role === 'reviewer' ? '{"approve": true, "issues": [], "summary": "ok"}' : 'done',
        act: (req) => {
          if (req.role === 'builder') writeFileSync(join(req.cwd, 'rest.txt'), 'rest\n');
        },
      },
      { id: 'claude' },
    );
    const ctx = { store, adapters: adapterMap([codex, claude]), cwd: home };
    const { createProject } = await import('../src/index.js');
    const project = await createProject(store, [{ provider: 'codex' }, { provider: 'claude' }], {
      repoPath: r,
      goal: 'Add two files',
      quick: true,
      routing: {
        builder: [{ provider: 'codex' }, { provider: 'claude' }],
        reviewer: [{ provider: 'claude' }],
      },
      reviewEffort: 'same',
    });
    const manager = new BrainManager(ctx, home);
    manager.start(project.id);
    await until(() => store.projects.get(project.id)?.status === 'done', 30_000);
    await until(() => !manager.isRunning(project.id));
    const claudeBuild = claude.requests.find((q) => q.role === 'builder')!;
    expect(claudeBuild.prompt).toContain('ran out of usage partway through this task');
    expect(claudeBuild.prompt).toContain('It is already in this folder');
    const p = store.projects.get(project.id)!;
    expect(git(r, 'show', `${p.integrationBranch}:half.txt`)).toBe('half');
    expect(git(r, 'show', `${p.integrationBranch}:rest.txt`)).toBe('rest');
  });
});
