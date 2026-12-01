import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { classicSetup } from './wizard';

// The whole project flow in demo mode: wizard → clarify → run → answer a question → inspect a
// task → change a decision → approve the merge.
const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, 'screenshots');
let app: ElectronApplication;
let page: Page;
let home: string;
let repo: string;
let remote: string;

const git = (...args: string[]) =>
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
    {
      cwd: repo,
      encoding: 'utf8',
    },
  ).trim();

test.beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'plenum-e2e-home-'));
  repo = mkdtempSync(join(tmpdir(), 'plenum-e2e-repo-'));
  mkdirSync(shots, { recursive: true });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), '# greeter\n');
  writeFileSync(
    join(repo, 'check.js'),
    "const fs = require('fs');\nif (fs.existsSync('greet.js') && require('./greet.js')('Ada') !== 'Hello, Ada!') process.exit(1);\n",
  );
  writeFileSync(
    join(repo, 'package.json'),
    '{ "name": "greeter", "scripts": { "test": "node check.js" } }\n',
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  // A bare repo standing in for GitHub, so finishing can merge here and then push.
  remote = mkdtempSync(join(tmpdir(), 'plenum-e2e-remote-'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main'], { cwd: remote });
  git('remote', 'add', 'origin', remote);
  git('push', '-q', '-u', 'origin', 'main');

  app = await electron.launch({
    args: [join(here, '../out/main/index.js')],
    env: {
      ...process.env,
      PLENUM_DEMO: '1',
      PLENUM_DEMO_ASK: '1',
      PLENUM_HOME: home,
      PLENUM_E2E_REPO: repo,
    },
  });
  page = await app.firstWindow();
  await page.setViewportSize({ width: 1320, height: 860 });
});

test.afterAll(async () => {
  await app?.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
  rmSync(remote, { recursive: true, force: true });
});

test('creates a project in three steps, with the test command guessed', async () => {
  await page.getByRole('button', { name: /^Relay/ }).click();
  await expect(page.getByRole('heading', { name: 'Start your first relay' })).toBeVisible();
  await page.getByRole('button', { name: 'New with lanes' }).click();

  const dialog = page.getByRole('dialog', { name: 'New with lanes' });
  // A new folder's Location row: the Change button stays on one line beside a long path.
  await dialog.getByRole('radio', { name: /Create a new folder/ }).click();
  const change = dialog.getByRole('button', { name: 'Change', exact: true });
  expect((await change.boundingBox())!.height).toBeLessThan(40);
  await page.screenshot({ path: join(shots, '4a-new-folder.png') });
  await dialog.getByRole('radio', { name: /Use a folder/ }).click();
  // Where: a folder is required.
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose a folder and set it up first');
  await dialog.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(dialog.getByLabel('Ready')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next' }).click();

  // What: the goal is required; the test command was guessed from package.json.
  await classicSetup(dialog);
  await expect(dialog.getByRole('textbox', { name: 'Test command' })).toHaveValue('npm test');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Describe the goal');
  await dialog.getByRole('textbox', { name: 'Goal' }).fill('Add a greet() helper and document it.');
  await classicSetup(dialog);
  await expect(dialog.getByText('Plans', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('radiogroup', { name: 'Permission level' })).toBeVisible();
  await page.screenshot({ path: join(shots, '4-new-project.png') });
  await dialog.getByRole('button', { name: 'Next' }).click();

  // Clarify: questions with the recommended answer picked, and a draft plan to edit.
  await expect(dialog.getByText('What should greet() say?')).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByRole('radio', { name: /Hello, <name>!/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  // A long answer wraps inside its button instead of spilling out of a one-line pill.
  const long = dialog.getByRole('radio', { name: 'Hi <name>' });
  await long.evaluate((el) => {
    el.textContent =
      'Flappy-style: ball falls under gravity, each click or space gives an upward bounce, and the player steers it into a rim that scrolls or moves along the screen as the run goes on';
  });
  const fit = await dialog.getByRole('radio', { name: /^Flappy-style/ }).evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    spills: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
    inside: el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right + 1,
  }));
  await page.screenshot({ path: join(shots, '4b-long-answers.png') });
  expect(fit).toMatchObject({ spills: false, inside: true });
  expect(fit.height).toBeGreaterThan(40);
  await dialog.getByRole('radio', { name: 'The README' }).click();
  // A changed answer offers to redo the draft plan around it.
  await dialog.getByRole('button', { name: 'Re-plan with my answers' }).click();
  await expect(dialog.getByRole('button', { name: 'Re-plan with my answers' })).toBeHidden({
    timeout: 20_000,
  });
  await expect(dialog.getByRole('textbox', { name: 'Task 1 title' })).toHaveValue(
    'Add a greet() helper',
  );
  await dialog.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('stops to ask a question, then carries on by itself after the answer', async () => {
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/plenum-e2e-repo/);
  const needsYou = page.getByRole('region', { name: 'Needs you' });
  await expect(needsYou).toContainText('Which tone should the usage notes use?', {
    timeout: 30_000,
  });
  await expect(page.getByRole('button', { name: /^Inbox/ })).toContainText('1');
  await needsYou.getByRole('radio', { name: 'Friendly, with examples' }).click();
  await needsYou.getByRole('button', { name: 'Answer' }).click();
  await expect(needsYou).toBeHidden();
});

test('runs on its own and asks before merging', async () => {
  const banner = page.getByRole('article', { name: /Ready to merge/ });
  await expect(banner).toBeVisible({ timeout: 30_000 });
  await expect(banner).toContainText('Add a greet() helper');

  const tasks = page.getByRole('region', { name: 'Tasks' });
  await expect(tasks).toContainText('2 of 2 merged');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity).toContainText('Tests passed');
  await expect(activity).toContainText(/Merged into plenum\/integration/);
  await expect(activity).toContainText('You answered: Which tone should the usage notes use?');
  await page.screenshot({ path: join(shots, '5-project.png') });

  // Nothing reached the user's branch yet.
  expect(git('log', '--oneline', 'main')).not.toContain('plenum');
});

test('shows what a task changed', async () => {
  await page
    .getByRole('region', { name: 'Tasks' })
    .getByRole('button', { name: /^Add a greet\(\) helper/ })
    .click();
  const drawer = page.getByRole('dialog', { name: 'Add a greet() helper' });
  await expect(drawer).toContainText('Built by Codex');
  await expect(drawer).toContainText('Reviewed by Claude');
  await expect(drawer).toContainText('greet.js');
  await expect(drawer).toContainText('module.exports = (name) =>');
  await page.screenshot({ path: join(shots, '6-task.png') });
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('keeps every answer as a decision, and a changed one can queue a task', async () => {
  await page.getByRole('tab', { name: /Decisions/ }).click();
  const panel = page.getByRole('region', { name: 'Decisions' });
  await expect(panel).toContainText('What should greet() say?');
  await expect(panel).toContainText('The README');
  await expect(panel).toContainText('Friendly, with examples');
  await panel.getByRole('button', { name: 'Change: Where should the usage notes live?' }).click();
  await panel
    .getByRole('textbox', { name: 'New answer: Where should the usage notes live?' })
    .fill('A USAGE.md file');
  await panel.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(panel).toContainText('Changed earlier · 1');
  await expect(page.getByRole('region', { name: 'Tasks' })).toContainText(
    'Apply: Where should the usage notes live?',
  );
  await page.getByRole('tab', { name: 'Activity' }).click();
});

test('steers from the board and the chat, changing nothing until you apply', async () => {
  const board = page.getByRole('region', { name: 'Tasks' });
  // Board: add a task by hand, then edit it.
  await board.getByRole('button', { name: 'Add a task' }).click();
  const add = page.getByRole('dialog', { name: 'Add a task' });
  await add.getByRole('textbox', { name: 'Title' }).fill('Add a wave() helper');
  await add.getByRole('button', { name: 'Add task' }).click();
  await expect(board).toContainText('Add a wave() helper');
  await board.getByRole('button', { name: 'Actions for Add a wave() helper' }).click();
  await page.getByRole('button', { name: 'Edit…' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit task' });
  await edit.getByRole('textbox', { name: 'Title' }).fill('Add a wave() helper with an emoji');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(board).toContainText('Add a wave() helper with an emoji');

  // Chat: the planner proposes; only what you tick is applied.
  await page.getByRole('tab', { name: 'Chat' }).click();
  await page
    .getByRole('textbox', { name: 'Message to the project' })
    .fill('add a goodbye helper, keep docs short');
  await page.getByRole('button', { name: 'Send' }).click();
  const proposal = page.getByRole('group', { name: 'Proposed changes' });
  await expect(proposal).toContainText('Add “Add a farewell() helper”');
  await expect(board).not.toContainText('Add a farewell() helper');
  await proposal.getByRole('checkbox', { name: /Decision/ }).uncheck();
  await proposal.getByRole('button', { name: 'Apply 1 change' }).click();
  await expect(page.getByRole('region', { name: 'Chat' })).toContainText(
    'Added “Add a farewell() helper”',
  );
  await expect(board).toContainText('Add a farewell() helper');
  await page.getByRole('tab', { name: 'Activity' }).click();
  // Leave the board as the next tests expect it: skip the two tasks added here.
  for (const title of ['Add a wave() helper with an emoji', 'Add a farewell() helper']) {
    await board.getByRole('button', { name: `Actions for ${title}` }).click();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
  }
});

test('finishing says where the work goes, merges here and pushes to GitHub', async () => {
  const card = page.getByRole('article', { name: /Ready to merge/ });
  // Where it goes, named, and your folder against GitHub (from a fetch). The path is as git
  // reports it (macOS adds /private, Windows may shorten it), so match the folder's name.
  await expect(card).toContainText(
    new RegExp(`Merges into main in your folder .*${basename(repo)}\\. GitHub isn't changed\\.`),
  );
  await expect(card).toContainText('main here matches');
  await card.getByRole('radio', { name: 'Merge here, then push' }).click();
  await expect(card).toContainText('then pushes main to');
  await expect(card.getByRole('radio', { name: 'Merge here, then push' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.waitForTimeout(300); // the highlight fades over
  await page.screenshot({ path: join(shots, '8-finish.png') });
  await card.getByRole('button', { name: 'Merge and push' }).click();
  await expect(page.getByRole('alert')).toContainText('Merged here and pushed to GitHub');
  await expect(card).toBeHidden();
  expect(git('show', 'main:greet.js')).toContain('Hello, ${name}!');
  expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
  // GitHub has it now, and the project says so.
  expect(
    execFileSync('git', ['show', 'main:greet.js'], { cwd: remote, encoding: 'utf8' }),
  ).toContain('Hello, ${name}!');
  await expect(page.getByText('main here matches')).toBeVisible();

  await page.getByRole('button', { name: /^Inbox/ }).click();
  await expect(page.getByRole('heading', { name: "You're all caught up" })).toBeVisible();
  await expect(page.getByText('Answered', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Merged', { exact: false }).first()).toBeVisible();
});

test('usage shows every request the project made', async () => {
  await page.getByRole('button', { name: /^Usage/ }).click();
  await expect(page.getByRole('heading', { name: 'Usage', exact: true })).toBeVisible();
  const recent = page.getByRole('region', { name: 'Recent requests' });
  await expect(recent).toContainText('Project · build');
  await expect(recent).toContainText('Project · review');
  await expect(page.getByRole('region', { name: 'Codex usage' })).toContainText('Requests');
  await page.screenshot({ path: join(shots, '7-usage.png') });
});
