import { expect, test, type Page } from '@playwright/test';

// BBUI in live mode, in a browser, behind the lab's Apache. The address, http://apache, is not a
// secure context: the pages must do without what a browser keeps for one.

/** What the page asks and what goes wrong in it, from before its first request. */
function follow(page: Page) {
  const seen = { requests: [] as string[], refused: [] as string[], errors: [] as string[] };
  page.on('request', (request) => seen.requests.push(request.url()));
  page.on('requestfailed', (request) => seen.refused.push(`failed ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400) seen.refused.push(`${response.status()} ${response.url()}`);
  });
  page.on('pageerror', (error) => seen.errors.push(String(error)));
  return seen;
}

test.describe('an operator', () => {
  test.use({ httpCredentials: { username: 'jdoe', password: 'jdoe-lab' } });

  test('opens the live site: signed in, not connected yet, and no simulator', async ({ page }) => {
    const seen = follow(page);
    await page.goto('');
    await expect(page.getByText('Not connected yet').first()).toBeVisible();
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    await page.getByRole('button', { name: 'jdoe' }).click();
    await expect(page.getByText('Signed in as jdoe (operator)')).toBeVisible();
    await page.keyboard.press('Escape');

    // Every page of the sidebar: a page may load a module of its own.
    const sidebar = page.locator('aside');
    for (const name of ['Operations', 'Hosts', 'Slurm', 'Alerts', 'Logs', 'Overview']) {
      await sidebar.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeAttached();
      await expect(page.getByText('Not connected yet').first()).toBeVisible();
      await expect(page.getByText('Simulated cluster')).toHaveCount(0);
    }
    await page.waitForLoadState('networkidle');

    expect(seen.requests.filter((url) => /\/startDemo-/.test(url))).toEqual([]);
    expect(seen.requests.filter((url) => /\/startLive-/.test(url))).toHaveLength(1);
    expect(seen.refused).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
});

test.describe('a viewer', () => {
  test.use({ httpCredentials: { username: 'akim', password: 'akim-lab' } });

  test('has neither Slurm nor Logs in the sidebar', async ({ page }) => {
    await page.goto('');
    const sidebar = page.locator('aside');
    await expect(sidebar.getByRole('link', { name: 'Hosts', exact: true })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Slurm', exact: true })).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: 'Logs', exact: true })).toHaveCount(0);
  });
});
