import { expect, test, type Page } from '@playwright/test';

const saved = (page: Page) =>
  page.evaluate(
    () =>
      (JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}').savedFilters ?? []).map(
        (f: { name: string }) => f.name
      ) as string[]
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('bbui.preferences') !== null) return;
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({
        version: 1,
        savedFilters: [
          { id: '1', page: 'alerts', name: 'Disk', search: 'q=disk', createdAt: 1 },
          { id: '2', page: 'alerts', name: 'Critical', search: 'state=firing', createdAt: 2 },
        ],
      })
    );
  });
  await page.goto('/profile?tab=saved-filters');
});

test('Escape after typing a new name keeps the old one, in the browser', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename Disk' }).click();
  const field = page.getByRole('textbox', { name: 'Name of Disk' });
  await field.fill('Full disks');
  await field.press('Escape');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Disk', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename Disk' })).toBeFocused();
  expect(await saved(page)).toEqual(['Disk', 'Critical']);
});

test('Enter saves the new name once, in the browser', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename Disk' }).click();
  const field = page.getByRole('textbox', { name: 'Name of Disk' });
  await field.fill('Full disks');
  await field.press('Enter');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Full disks', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename Full disks' })).toBeFocused();
  expect(await saved(page)).toEqual(['Full disks', 'Critical']);
});
