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

test('the icon of the tab loads under the base path', async ({ page, request }) => {
  test.skip(baseUrl === undefined, 'BASE_PATH_URL is only set by make test-e2e-image');
  await page.goto(`${baseUrl}hosts/c017`);
  const href = await page.locator('link[rel="icon"]').getAttribute('href');
  expect(href).toMatch(/^\/webui\/bbui\/assets\//);
  const res = await request.get(new URL(href!, baseUrl).href);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^image\/svg\+xml/);
});

test('a host section loads, links and reloads under the base path', async ({ page }) => {
  test.skip(baseUrl === undefined, 'BASE_PATH_URL is only set by make test-e2e-image');
  await page.goto(`${baseUrl}hosts/c017/logs`);
  await expect(page.getByRole('heading', { level: 1, name: 'c017' })).toBeVisible();
  const sections = page.getByRole('navigation', { name: 'Host sections' });
  await expect(sections.getByRole('link', { name: 'Logs' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await sections.getByRole('link', { name: /^Probes/ }).click();
  await expect(page).toHaveURL(/\/webui\/bbui\/hosts\/c017\/probes(\?|$)/);
  await page.reload();
  await expect(page).toHaveURL(/\/webui\/bbui\/hosts\/c017\/probes(\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'c017' })).toBeVisible();
  await expect(sections.getByRole('link', { name: /^Probes/ })).toHaveAttribute(
    'aria-current',
    'page'
  );
});
