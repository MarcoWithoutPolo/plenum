import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';

// 1.1 "Simpler": your defaults in Settings → New projects, and a New project dialog that is
// where, goal, Start. Demo mode.
const here = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let page: Page;
let home: string;
let repo: string;

test.beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'plenum-e2e-home-'));
  repo = mkdtempSync(join(tmpdir(), 'plenum-e2e-repo-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: repo,
    });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), '# greeter\n');
  writeFileSync(join(repo, 'index.html'), '<h1>Greeter</h1>');
  writeFileSync(
    join(repo, 'package.json'),
    '{ "name": "greeter", "scripts": { "test": "node -e 0" } }\n',
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  app = await electron.launch({
    args: [join(here, '../out/main/index.js')],
    env: { ...process.env, PLENUM_DEMO: '1', PLENUM_HOME: home, PLENUM_E2E_REPO: repo },
  });
  page = await app.firstWindow();
  await page.setViewportSize({ width: 1320, height: 860 });
});

test.afterAll(async () => {
  await app?.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
});

const preset = (scope: Locator, name: string) =>
  scope
    .getByRole('radiogroup', { name: 'Preset' })
    .getByRole('radio', { name: new RegExp(`^${name}`) });

async function openNewProject(): Promise<Locator> {
  await page
    .getByRole('button', { name: /^Relay/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'New with lanes' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New with lanes' });
  // A dialog closed by accident reopens where it was; a new one starts at Where.
  const goal = dialog.getByRole('textbox', { name: 'Goal' });
  await expect(goal.or(dialog.getByRole('button', { name: 'Choose a folder' }))).toBeVisible();
  if (await goal.isHidden()) {
    await dialog.getByRole('button', { name: 'Choose a folder' }).click();
    await expect(dialog.getByLabel('Ready')).toBeVisible();
    await dialog.getByRole('button', { name: 'Next' }).click();
    await goal.waitFor();
  }
  return dialog;
}

test('Settings → New projects: a preset, its settings, and what you changed', async () => {
  await page.getByRole('button', { name: /^Settings/ }).click();
  const section = page.getByRole('region', { name: 'New projects' });
  await expect(preset(section, 'Balanced')).toHaveAttribute('aria-checked', 'true');
  await preset(section, 'Fast').click();
  await expect(preset(section, 'Fast')).toHaveAttribute('aria-checked', 'true');
  await section.getByRole('button', { name: /^Customize/ }).click();
  const attempts = section.getByRole('radiogroup', { name: 'Attempts per task' });
  await expect(attempts.getByRole('radio', { name: '2' })).toHaveAttribute('aria-checked', 'true');
  await attempts.getByRole('radio', { name: '4' }).click();
  await expect(preset(section, 'Fast')).toHaveAccessibleName(/Fast \(changed\)/);
  await section.getByRole('button', { name: 'Back to Fast as it is' }).click();
  await expect(preset(section, 'Fast')).toHaveAccessibleName(/^Fast$/);
});

test('New project: where, goal, Start, with your defaults and no questions step', async () => {
  const dialog = await openNewProject();
  // Fast from Settings, and only two steps (no Clarify).
  await expect(preset(dialog, 'Fast')).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('list', { name: 'Steps' }).getByRole('listitem')).toHaveCount(2);
  await expect(dialog.getByRole('group', { name: 'How it runs' })).toContainText('builds');
  // Everything else waits behind Customize.
  await expect(dialog.getByRole('radiogroup', { name: 'Permission level' })).toBeHidden();
  await dialog
    .getByRole('textbox', { name: 'Goal' })
    .fill('A greet() helper with tests, and a README that documents it.');
  await expect(dialog.getByText('Quick task')).toBeHidden();
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/plenum-e2e-repo|greeter/i);
});

test('Thorough keeps the questions before Start', async () => {
  const dialog = await openNewProject();
  await preset(dialog, 'Thorough').click();
  await expect(dialog.getByRole('list', { name: 'Steps' }).getByRole('listitem')).toHaveCount(3);
  await expect(dialog.getByRole('button', { name: 'Next' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
});

test('a short goal that reads like one change is offered as a Quick task', async () => {
  const dialog = await openNewProject();
  await preset(dialog, 'Balanced').click();
  await dialog.getByRole('textbox', { name: 'Goal' }).fill('Fix the footer link');
  const quick = dialog.getByRole('checkbox', { name: /Quick task/ });
  await expect(quick).toBeChecked();
  await expect(dialog.getByRole('group', { name: 'How it runs' })).toContainText(
    'one task, no planning',
  );
  await quick.uncheck();
  await expect(dialog.getByRole('group', { name: 'How it runs' })).not.toContainText(
    'one task, no planning',
  );
  await dialog.getByRole('button', { name: 'Close' }).click();
});

test('Made for and Out of scope (1.2): chosen in settings, shown on the page, with a task for a new target', async () => {
  // The project started in the test above.
  await page
    .getByRole('button', { name: /^Relay/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /plenum-e2e-repo/ })
    .first()
    .click();
  // Let that run end first: the engine settles what the project is made for from the code (no
  // viewport tag: computer only), and the offer below is about what you add to that.
  await expect(
    page.getByRole('button', { name: /^(Start|Resume|Keep improving)$/ }).first(),
  ).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Project actions' }).click();
  await page.getByRole('button', { name: 'Team and settings…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Project settings' });
  await dialog
    .getByRole('group', { name: 'Themes' })
    .getByRole('checkbox', { name: 'Dark' })
    .check();
  await expect(dialog.getByRole('checkbox', { name: /Add a task: Add a dark mode/ })).toBeChecked();
  await dialog.getByRole('textbox', { name: 'Out of scope' }).fill('No login\nEnglish only');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('No login · English only')).toBeVisible();
  await expect(page.getByText('Computer · light and dark')).toBeVisible();
  await expect(
    page.getByText(/Added a task for the new targets: Add a dark mode/).first(),
  ).toBeVisible();
});
