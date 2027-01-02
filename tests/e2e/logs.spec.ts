import { expect, test } from '@playwright/test';

// What the unit tests cannot say of the log lines: what a real browser does of a key once the focus
// has moved.

test('Enter on a line of the Logs page opens it, and it stays open', async ({ page }) => {
  await page.goto('/logs');
  const lines = page.getByRole('log', { name: 'Host logs' });
  // Paused, the lines stay where they are.
  await page.getByRole('button', { name: 'Pause' }).click();
  await lines.getByRole('button').first().focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Log line' });
  await expect(drawer.getByRole('button', { name: 'Close' })).toBeFocused();
  // The same key must not press what it has just opened.
  await page.keyboard.press('Shift');
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});
