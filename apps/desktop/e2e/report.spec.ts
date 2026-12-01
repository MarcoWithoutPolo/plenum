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

// 1.4 "Show your work": the report on a finished project, in the Markdown export, and Usage →
// By project. Demo mode, with a quick task that runs to the end.
const here = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let page: Page;
let home: string;
let repo: string;
let saved: string;

test.beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'plenum-e2e-home-'));
  repo = mkdtempSync(join(tmpdir(), 'plenum-e2e-report-'));
  saved = join(home, 'export.md');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: repo,
    });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), '# site\n');
  writeFileSync(
    join(repo, 'package.json'),
    '{ "name": "site", "scripts": { "test": "node -e 0" } }\n',
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  app = await electron.launch({
    args: [join(here, '../out/main/index.js')],
    env: {
      ...process.env,
      PLENUM_DEMO: '1',
      PLENUM_HOME: home,
      PLENUM_E2E_REPO: repo,
      PLENUM_E2E_SAVE: saved,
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

test('a finished project shows its report, and the export includes it', async () => {
  test.setTimeout(150_000);
  await page
    .getByRole('button', { name: /^Relay/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'New with lanes' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New with lanes' });
  await dialog.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(dialog.getByLabel('Ready')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('textbox', { name: 'Goal' }).fill('Add a greet() helper');
  await expect(dialog.getByRole('checkbox', { name: /Quick task/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByText('Goal met', { exact: true }).first()).toBeVisible({
    timeout: 120_000,
  });
  // A finished project opens its report by itself.
  const report = page.getByRole('region', { name: 'Report' });
  await expect(report).toBeVisible();
  await expect(report).toContainText(/1 merged, 0 failed, 0 skipped/);
  await expect(report).toContainText('lines changed');
  await expect(report.getByRole('table')).toContainText('building');
  // The Report button hides and shows it.
  await page.getByRole('button', { name: 'Report' }).click();
  await expect(report).toBeHidden();
  await page.getByRole('button', { name: 'Report' }).click();
  await expect(report).toBeVisible();

  await page.getByRole('button', { name: 'Project actions' }).click();
  await page.getByRole('button', { name: 'Export as Markdown…' }).click();
  await expect.poll(() => existsSync(saved)).toBe(true);
  const md = readFileSync(saved, 'utf8');
  expect(md).toContain('## Report');
  expect(md).toContain('1 merged, 0 failed, 0 skipped');
});

test('Usage → By project lists the project', async () => {
  await page
    .getByRole('button', { name: /^Usage/ })
    .first()
    .click();
  const byProject = page.getByRole('region', { name: /By project/ });
  await expect(byProject).toBeVisible();
  await expect(byProject.getByRole('button', { name: /plenum-e2e-report|site/i })).toBeVisible();
  await byProject.getByRole('button', { name: /plenum-e2e-report|site/i }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/plenum-e2e-report|site/i);
});
