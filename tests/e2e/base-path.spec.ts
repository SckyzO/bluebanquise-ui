import { expect, test } from '@playwright/test';

// The image under BBUI_BASE_PATH=/webui/bbui/ (a reverse proxy that keeps the prefix). Set by
// make test-e2e-image only: the dev server has no base path.
const baseUrl = process.env.BASE_PATH_URL;

test('a host page loads, links and reloads under the base path', async ({ page }) => {
  test.skip(baseUrl === undefined, 'BASE_PATH_URL is only set by make test-e2e-image');
  await page.goto(`${baseUrl}hosts/c017`);
  await expect(page.getByRole('heading', { level: 1, name: 'c017' })).toBeVisible();
  await expect(page.getByText('quartz').first()).toBeVisible();
  await page.getByRole('link', { name: 'Hosts', exact: true }).first().click();
  // Anchored on the list: the page already started under /webui/bbui/hosts/c017.
  await expect(page).toHaveURL(/\/webui\/bbui\/hosts\/?(\?|$)/);
  await page.reload();
  await expect(page).toHaveURL(/\/webui\/bbui\/hosts\/?(\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'Hosts' })).toBeVisible();
});
