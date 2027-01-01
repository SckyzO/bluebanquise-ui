import { expect, test } from '@playwright/test';

// On purpose, to see the archive of a failed test. This commit goes before the merge.
test('a test that fails on purpose', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Not there' })).toBeVisible({ timeout: 2_000 });
});
