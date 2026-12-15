import { expect, test, type Locator, type Page } from '@playwright/test';

// Types a word, steps the caret back into it, types more, and checks the field kept every key
// and the caret after the inserted text, with the value in the URL.
async function typeInTheMiddle(page: Page, field: Locator, param: string) {
  await field.click();
  await page.keyboard.type('abcdef');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('XYZ');
  await expect(field).toHaveValue('abcXYZdef');
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(6);
  await expect(page).toHaveURL(new RegExp(`[?&]${param}=abcXYZdef(&|$)`));
  // Still there once the URL has settled.
  await expect(field).toHaveValue('abcXYZdef');
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(6);
}

test('the Alerts search keeps the caret when typing in the middle', async ({ page }) => {
  await page.goto('/alerts');
  await typeInTheMiddle(page, page.getByLabel('Filter alerts'), 'q');
});

test('the Logs line filter keeps the caret when typing in the middle', async ({ page }) => {
  await page.goto('/logs');
  await typeInTheMiddle(page, page.getByLabel('Line contains'), 'contains');
});

test('the Hosts search keeps the caret when typing in the middle', async ({ page }) => {
  await page.goto('/hosts');
  await typeInTheMiddle(page, page.getByRole('searchbox'), 'q');
});

test('a saved Alerts filter survives a reload and opens from the Saved menu', async ({ page }) => {
  await page.goto('/alerts?state=firing&q=disk');
  await page.getByRole('button', { name: 'Save filter' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Disk problems');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Another set of filters, then the same page after a reload: the filter is still saved.
  await page.goto('/alerts');
  await page.reload();
  await expect(page.getByLabel('Filter alerts')).toHaveValue('');
  await page.getByRole('button', { name: /^Saved/ }).click();
  await page.getByRole('menuitem', { name: 'Disk problems' }).click();
  await expect(page).toHaveURL(/\/alerts\?state=firing&q=disk$/);
  await expect(page.getByLabel('Filter alerts')).toHaveValue('disk');
});

// A slow machine commits the router's state late. Two changes made one after the other must both
// reach the URL, whatever the commit has caught up with.
async function throttleCpu(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
}

test('two Alerts filter changes in a row both reach the URL on a slow machine', async ({
  page,
}) => {
  await page.goto('/alerts');
  await throttleCpu(page);
  await page.getByRole('group', { name: 'Severity' }).getByRole('button').first().click();
  await page.getByRole('radio', { name: 'Firing' }).click();
  await expect(page).toHaveURL(/[?&]state=firing(&|$)/);
  await expect(page).toHaveURL(/[?&]severity=/);
});

test('two Logs filter changes in a row both reach the URL on a slow machine', async ({ page }) => {
  await page.goto('/logs');
  await throttleCpu(page);
  await page.getByRole('group', { name: 'Level' }).getByRole('button').first().click();
  await page.getByLabel('Time range').selectOption('1h');
  await expect(page).toHaveURL(/[?&]range=1h(&|$)/);
  await expect(page).toHaveURL(/[?&]level=/);
});

test('the Save dialog opens on its name, and the focus comes back to Save filter', async ({
  page,
}) => {
  await page.goto('/alerts?state=firing');
  const save = page.getByRole('button', { name: 'Save filter' });
  await save.click();
  const name = page.getByRole('dialog').getByLabel('Name');
  await expect(name).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(save).toBeFocused();
  await save.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(save).toBeFocused();
});

test('a saved filter opens from the Saved menu with the keyboard, in one step', async ({
  page,
}) => {
  await page.goto('/alerts?state=firing');
  await page.getByRole('button', { name: 'Save filter' }).click();
  await page.keyboard.press('Enter');
  await page.goto('/alerts');
  await page.getByRole('button', { name: /^Saved/ }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/alerts\?state=firing$/);
  // One entry, not two: Back leaves the page for the one before.
  await page.goBack();
  await expect(page).toHaveURL(/\/alerts$/);
});

test('/ focuses the search field of Hosts, Alerts and Logs', async ({ page }) => {
  const fields = [
    ['/hosts', page.getByRole('searchbox')],
    ['/alerts', page.getByLabel('Filter alerts')],
    ['/logs', page.getByLabel('Line contains')],
  ] as const;
  for (const [path, field] of fields) {
    await page.goto(path);
    await expect(field).toBeVisible();
    await page.keyboard.press('/');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
  }
});
