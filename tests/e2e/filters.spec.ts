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
