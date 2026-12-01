import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  changesWhatYouSee,
  detectTargets,
  targetsLine,
  targetsRule,
} from '../src/preview/targets.js';
import { shotPlan, viewsFor } from '../src/preview/snapshot.js';
import { parseClarify } from '../src/brain/clarify.js';
import { scopeSection } from '../src/brain/prompts.js';
import { Store } from '../src/store/store.js';

const root = mkdtempSync(join(tmpdir(), 'plenum-targets-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const site = (name: string, files: Record<string, string>) => {
  const dir = join(root, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

describe('what a web project is made for (1.2)', () => {
  it('reads phones from a viewport tag and dark mode from the styles', () => {
    const dir = site('shop', {
      'index.html': '<meta name="viewport" content="width=device-width"><h1>Shop</h1>',
      'style.css': '@media (prefers-color-scheme: dark) { body { background: #000 } }',
    });
    expect(detectTargets(dir)).toMatchObject({
      screens: ['computer', 'phone'],
      themes: ['light', 'dark'],
      source: 'code',
    });
  });

  it('pages without a viewport tag are made for computers, in light', () => {
    const dir = site('dash', { 'index.html': '<h1>Office dashboard</h1>', 'app.css': 'h1{}' });
    expect(detectTargets(dir)).toMatchObject({
      screens: ['computer'],
      themes: ['light'],
      why: 'from the code: no viewport tag',
    });
  });

  it('a folder with no page code yet has nothing to read', () => {
    expect(detectTargets(site('empty', { 'README.md': '# hi' }))).toBeUndefined();
  });

  it('says it in words, for the page and for the agents', () => {
    expect(targetsLine({ screens: ['computer', 'phone'], themes: ['light'] })).toBe(
      'Computer and phone · light',
    );
    expect(targetsRule({ screens: ['computer'], themes: ['light'] })).toBe(
      "Made for: computer, light theme. Don't add a dark mode, a phone layout, a separate tablet layout unless asked.",
    );
  });

  it('shoots only the targeted sizes and themes (all four views without targets)', () => {
    expect(viewsFor(null)).toEqual({ sizes: ['desktop', 'phone'], schemes: ['light', 'dark'] });
    const plan = shotPlan(['/'], [], { screens: ['computer'], themes: ['light'] });
    expect(plan.map((s) => s.name)).toEqual(['home-desktop-light']);
    expect(
      shotPlan(['/'], [], { screens: ['computer', 'tablet'], themes: ['dark'] }).map((s) => s.name),
    ).toEqual(['home-desktop-dark', 'home-tablet-dark']);
  });

  it('a change to logic only looks the same; markup, styles and assets don’t', () => {
    expect(changesWhatYouSee(['src/lib/sum.ts', 'test/sum.test.ts', 'package.json'])).toBe(false);
    expect(changesWhatYouSee(['src/components/Header.tsx'])).toBe(true);
    expect(changesWhatYouSee(['public/logo.svg'])).toBe(true);
    expect(changesWhatYouSee(['styles/site.css'])).toBe(true);
    expect(changesWhatYouSee(['app.js'])).toBe(true);
  });

  it('every agent sees the targets and what’s out of scope; reviewers are told not to ask', () => {
    const project = {
      targets: {
        screens: ['computer'] as 'computer'[],
        themes: ['light'] as 'light'[],
        source: 'you' as const,
        why: 'you',
      },
      outOfScope: ['No login', 'English only'],
    };
    const text = scopeSection(project, true);
    expect(text).toContain('MADE FOR');
    expect(text).toContain("Don't add a dark mode");
    expect(text).toContain('never ask for them');
    expect(text).toContain('- No login');
    expect(scopeSection({ targets: null, outOfScope: [] })).toBe('');
  });

  it('Clarify can suggest targets from the goal', () => {
    const parsed = parseClarify(
      JSON.stringify({
        questions: [],
        tasks: [{ title: 'Page', spec: 'Make the page.' }],
        targets: { screens: ['computer', 'phone'], themes: ['light'], why: 'a landing page' },
      }),
    );
    expect(parsed?.targets).toEqual({
      screens: ['computer', 'phone'],
      themes: ['light'],
      source: 'planner',
      why: "the planner's suggestion: a landing page",
    });
  });

  it('projects keep their targets and out-of-scope list', () => {
    const store = new Store(':memory:');
    const p = store.projects.create({
      name: 'x',
      repoPath: root,
      goal: 'g',
      baseBranch: 'main',
      routing: { planner: [], builder: [], reviewer: [] },
      outOfScope: ['- No login', 'no login', '  ', 'English only'],
    });
    expect(p.targets).toBeNull();
    expect(p.outOfScope).toEqual(['No login', 'English only']);
    const t = {
      screens: ['computer' as const],
      themes: ['dark' as const],
      source: 'you' as const,
      why: 'you',
    };
    store.projects.update(p.id, { targets: t });
    expect(store.projects.get(p.id)?.targets).toEqual(t);
  });
});
