import type { Locator } from '@playwright/test';

/**
 * The New project dialog as it was before 1.1, for tests written for it: Thorough (questions and
 * the draft plan before Start), not a Quick task, with Customize open so every setting is on
 * screen. Call it on the goal step; again after filling the goal (a short goal can be offered
 * as a Quick task) is harmless.
 */
export async function classicSetup(dialog: Locator): Promise<void> {
  await dialog
    .getByRole('radiogroup', { name: 'Preset' })
    .getByRole('radio', { name: /^Thorough/ })
    .click();
  const quick = dialog.getByRole('checkbox', { name: /Quick task/ });
  if ((await quick.count()) && (await quick.isChecked())) await quick.uncheck();
  const customize = dialog.getByRole('button', { name: /^Customize/ });
  if ((await customize.getAttribute('aria-expanded')) !== 'true') await customize.click();
}
