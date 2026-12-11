import { expect, test } from '@playwright/test';

// The image e2e starts a second container with BBUI_CLUSTER_NAME='a"b' (invalid JSON in
// /config.json) and points BAD_CONFIG_URL at it: the app must still start, on the defaults,
// with the warning banner. Skipped against the dev server, which has no such container.
const badConfigUrl = process.env.BAD_CONFIG_URL;

test('a broken config.json starts the app on the defaults with a warning', async ({ page }) => {
  test.skip(badConfigUrl === undefined, 'BAD_CONFIG_URL is only set by `make test-e2e-image`');
  await page.goto(`${badConfigUrl}/`);
  await expect(page.getByText('config.json is not valid JSON: using the defaults.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cluster overview', level: 1 })).toBeVisible();
  await expect(page.getByText('atlas').first()).toBeVisible();
});

test('a good config.json shows no warning and the configured cluster name', async ({ page }) => {
  const name = process.env.EXPECT_CLUSTER_NAME;
  test.skip(name === undefined, 'EXPECT_CLUSTER_NAME is only set by `make test-e2e-image`');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Cluster overview', level: 1 })).toBeVisible();
  await expect(page.getByText(name ?? '').first()).toBeVisible();
  await expect(page.getByText(/config\.json/)).toHaveCount(0);
});
