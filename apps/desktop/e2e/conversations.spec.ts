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

// 1.3 "Conversations": attachments, search and the Ctrl+K palette, export, the agreement meter
// and asking one council member again. Demo mode.
const here = dirname(fileURLToPath(import.meta.url));
let app: ElectronApplication;
let page: Page;
let home: string;
let dir: string;

test.beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'plenum-e2e-home-'));
  dir = mkdtempSync(join(tmpdir(), 'plenum-e2e-files-'));
  writeFileSync(join(dir, 'notes.md'), '# Notes\nThe footer link points to the old site.\n');
  app = await electron.launch({
    args: [join(here, '../out/main/index.js')],
    env: {
      ...process.env,
      PLENUM_DEMO: '1',
      PLENUM_HOME: home,
      PLENUM_E2E_SAVE: join(dir, 'export.md'),
    },
  });
  page = await app.firstWindow();
  await page.setViewportSize({ width: 1320, height: 860 });
});

test.afterAll(async () => {
  await app?.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

test('a file goes with a chat message and shows on it', async () => {
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.locator('input[type="file"]').setInputFiles(join(dir, 'notes.md'));
  const attached = page.getByRole('list', { name: 'Attached' });
  await expect(attached).toContainText('notes.md');
  await page.getByRole('textbox', { name: 'Message' }).fill('What does this say about the footer?');
  await page.getByRole('button', { name: 'Send' }).click();
  // Sent: the composer is empty again, and the message keeps its file.
  await expect(page.getByRole('list', { name: 'Attached' }).first()).toContainText('notes.md');
  await expect(page.getByRole('button', { name: 'Remove notes.md' })).toHaveCount(0);
  // A file Plenum can't pass on says so.
  writeFileSync(join(dir, 'tool.exe'), 'MZ');
  await page.locator('input[type="file"]').setInputFiles(join(dir, 'tool.exe'));
  await expect(page.getByText(/can't be attached/).first()).toBeVisible();
});

test('export saves the chat as Markdown', async () => {
  await page.getByRole('button', { name: 'Export as Markdown' }).click();
  await expect.poll(() => existsSync(join(dir, 'export.md'))).toBe(true);
  const md = readFileSync(join(dir, 'export.md'), 'utf8');
  expect(md).toContain('## You');
  expect(md).toContain('Attached: notes.md');
});

test('Ctrl+K goes anywhere and searches every chat', async () => {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Go to or search' });
  await expect(palette).toBeVisible();
  await page.keyboard.type('footer');
  const result = palette
    .getByRole('option')
    .filter({ hasText: /footer/i })
    .first();
  await expect(result).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('settings');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('a council shows its agreement, and one member can be asked again', async () => {
  await page.getByRole('button', { name: 'Ask the council' }).click();
  await page.getByRole('textbox', { name: 'Message' }).fill('Best way to store small settings?');
  await page.getByRole('button', { name: 'Send' }).click();
  const answer = page.getByRole('article', { name: 'Council answer' });
  await expect(answer).toContainText('Keep small settings in one JSON file', { timeout: 30_000 });
  const agreement = page.getByRole('region', { name: 'Agreement' });
  await expect(agreement).toContainText('Write it atomically');
  await expect(agreement).toContainText(/1 of \d agree/);
  // Asking one member again redoes its answer and the merged answer.
  const again = page.getByRole('button', { name: /^Ask .* again$/ }).first();
  await again.click();
  await expect(page.getByRole('button', { name: /^Ask .* again$/ }).first()).toBeEnabled({
    timeout: 30_000,
  });
  await expect(answer).toContainText('Keep small settings in one JSON file');
});
