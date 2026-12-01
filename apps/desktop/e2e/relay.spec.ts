import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

// 1.5 "Relay": a conversation in a folder where the work carries on from one AI to the next when
// one runs out, an outside checker with notes you choose to send, rewind and apply. Demo mode,
// with the first AI running out partway through its first turn.
const here = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let page: Page;
let home: string;
let repo: string;

test.beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'plenum-e2e-home-'));
  repo = mkdtempSync(join(tmpdir(), 'plenum-e2e-relay-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: repo,
    });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), '# bakery\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  app = await electron.launch({
    args: [join(here, '../out/main/index.js')],
    env: {
      ...process.env,
      PLENUM_DEMO: '1',
      PLENUM_DEMO_RELAY_LIMIT: '1',
      PLENUM_HOME: home,
      PLENUM_E2E_REPO: repo,
    },
  });
  page = await app.firstWindow();
  await page.setViewportSize({ width: 1320, height: 900 });
});

test.afterAll(async () => {
  await app?.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
});

const thread = () => page.getByRole('list', { name: 'Relay thread' });

test('a new relay: the first AI runs out, the next carries on, and the checker leaves notes', async () => {
  test.setTimeout(120_000);
  await page
    .getByRole('button', { name: /^Relay/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Relay', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New relay' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New relay' });
  await dialog.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(dialog.getByLabel('Ready')).toBeVisible();
  await expect(dialog.getByRole('list', { name: 'Relay order' }).getByRole('listitem')).toHaveCount(
    3,
  );
  await dialog.getByRole('textbox', { name: 'Message' }).fill('Write the opening hours');
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(dialog).toBeHidden();

  await expect(
    page.getByRole('heading', { name: 'Write the opening hours', level: 1 }),
  ).toBeVisible();
  // Codex runs out mid-work; Claude carries on from the brief.
  await expect(thread()).toContainText(/Codex ran out of usage.*Claude carries on from here/, {
    timeout: 30_000,
  });
  await expect(thread()).toContainText('Picked up where the last AI stopped');
  // The checklist is done, so the outside checker sweeps the change by itself.
  const notes = page.getByRole('region', { name: 'Checker notes' });
  await expect(notes).toBeVisible({ timeout: 30_000 });
  await expect(notes).toContainText('2 notes: 1 must fix, 1 small');
  const must = notes.getByRole('checkbox', { name: /The notes have no heading/ });
  const small = notes.getByRole('checkbox', { name: /Each line could say who wrote it/ });
  await expect(must).toBeChecked();
  await expect(small).not.toBeChecked();
  await notes.getByRole('button', { name: 'Send 1 note to Claude' }).click();
  await expect(thread()).toContainText('The outside checker went over the work', {
    timeout: 15_000,
  });
  // Claude fixes the note it was sent; that turn doesn't start another sweep.
  await expect(thread()).toContainText('Done: "The outside checker went over the work', {
    timeout: 30_000,
  });
  await expect(page.getByRole('region', { name: 'Checker notes' })).toHaveCount(1);
  await expect(notes).toContainText('Sent');
  await expect(notes).toContainText('Dismissed');
  await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled({ timeout: 30_000 });
});

test('who works is a switch in the bar, noted in the thread', async () => {
  await page.getByRole('button', { name: 'Who works' }).click();
  await page.getByRole('button', { name: 'Work with Antigravity' }).click();
  await expect(thread()).toContainText('You switched from Claude to Antigravity');
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: 'Message' }).fill('Add the address too');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(thread()).toContainText('Done: "Add the address too"', { timeout: 30_000 });
});

test('rewind undoes the later steps; Apply asks to merge into your branch', async () => {
  await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled({ timeout: 30_000 });
  const entries = thread().getByRole('listitem');
  const first = entries.filter({ hasText: 'Picked up where the last AI stopped' }).first();
  await first.hover();
  await first.getByRole('button', { name: 'Rewind to here' }).click();
  await page
    .getByRole('dialog', { name: 'Rewind to here?' })
    .getByRole('button', { name: 'Rewind' })
    .click();
  await expect(thread()).toContainText('Undone by a rewind');
  await page.getByRole('button', { name: 'Apply' }).click();
  const banner = page.getByRole('article', { name: 'Ready to merge into main' });
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Approve merge' }).click();
  // The relay's work (as rewound) is now in your folder, on main.
  await expect.poll(() => existsSync(join(repo, 'relay.md')), { timeout: 15_000 }).toBe(true);
  expect(readFileSync(join(repo, 'relay.md'), 'utf8')).toContain('Write the opening hours');
});
