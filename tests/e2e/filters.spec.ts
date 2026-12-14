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
