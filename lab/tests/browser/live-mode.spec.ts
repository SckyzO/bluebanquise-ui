import { expect, test, type Page } from '@playwright/test';
import { AKIM, JDOE } from './helpers';

// BBUI in live mode, in a browser, behind the lab's Apache. The address, http://apache, is not a
// secure context: the pages must do without what a browser keeps for one.

/**
 * What BBUI gives up when its page is left: the curves of the Overview, what Operations reads of the
 * hosts in maintenance, in Supervision and in BBUI's store, and what Logs asks Loki. Its own
 * time limit ends a read the same way: on any other, it counts.
 */
const LEFT_WITH_PAGE =
  /\/(query_range|relay\/loki\/.+|supervision\/api\/hosts\/[^/]+(\/events)?|bbui\/api\/v1\/records\/search)$/;

/** What the page asks and what goes wrong in it, from before its first request. */
function follow(page: Page) {
  const seen = { requests: [] as string[], refused: [] as string[], errors: [] as string[] };
  page.on('request', (request) => seen.requests.push(request.url()));
  page.on('requestfailed', (request) => {
    const aborted = request.failure()?.errorText === 'net::ERR_ABORTED';
    if (aborted && LEFT_WITH_PAGE.test(new URL(request.url()).pathname)) return;
    seen.refused.push(`failed ${request.url()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) seen.refused.push(`${response.status()} ${response.url()}`);
  });
  page.on('pageerror', (error) => seen.errors.push(String(error)));
  return seen;
}

test.describe('an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('opens the live site: signed in, with what it reads, and no simulator', async ({ page }) => {
    const seen = follow(page);
    await page.goto('');
    await expect(page.getByText('Cluster overview')).toBeVisible();
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    await page.getByRole('button', { name: 'jdoe' }).click();
    await expect(page.getByText('Signed in as jdoe (operator)')).toBeVisible();
    await page.keyboard.press('Escape');

    // Every page of the sidebar: a page may load a module of its own.
    const sidebar = page.locator('aside');
    for (const { name, shows } of [
      { name: 'Operations', shows: /^.+, 488 hosts\. You are jdoe \(operator\)\.$/ },
      { name: 'Hosts', shows: /^488 hosts, \d+ need a look$/ },
      { name: 'Slurm', shows: /^\d+ partitions, read every .+ by the Slurm pack$/ },
      { name: 'Alerts', shows: /^\d+ alerts? in \d+ groups?, grouped by alertname/ },
      { name: 'Logs', shows: /^[1-9]\d* newest lines of the last .+ shown/ },
      { name: 'Overview', shows: /^of \d+ issues?, oldest .+ \(.+\)$/ },
    ]) {
      await sidebar.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeAttached();
      await expect(page.getByText(shows).first()).toBeVisible();
      await expect(page.getByText('Simulated cluster')).toHaveCount(0);
      await expect(page.getByText('Demo', { exact: true })).toHaveCount(0);
    }
    await page.waitForLoadState('networkidle');

    expect(seen.requests.filter((url) => /\/startDemo-/.test(url))).toEqual([]);
    expect(seen.requests.filter((url) => /\/startLive-/.test(url))).toHaveLength(1);
    expect(seen.refused).toEqual([]);
    expect(seen.errors).toEqual([]);
  });

  test('reads the alert rules Prometheus runs, in the Rules tab', async ({ page }) => {
    const seen = follow(page);
    // Straight there: the rules need nothing that the Overview reads.
    await page.goto('alerts');
    await page.getByRole('tab', { name: /^Rules/ }).click();
    const rowOf = (name: string) =>
      page
        .getByRole('table', { name: 'Rules' })
        .getByRole('row')
        .filter({ has: page.getByText(name, { exact: true }) });
    const memory = rowOf('HostOutOfMemory');
    await expect(memory).toContainText('Warning< 10Critical< 5');
    await expect(memory).toContainText("On the host's Memory used chart");
    // In no simple form: the whole expression, as Prometheus writes it.
    await expect(rowOf('HostInstanceFlapping')).toContainText(
      'changes(up[30m]) > 4 and (time() - node_boot_time_seconds > 600)'
    );
    await expect(page.getByText(/^Read from Prometheus .+ ago$/)).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(seen.refused).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
});

test.describe('a viewer', () => {
  test.use({ httpCredentials: AKIM });

  test('has neither Slurm nor Logs in the sidebar', async ({ page }) => {
    await page.goto('');
    const sidebar = page.locator('aside');
    await expect(sidebar.getByRole('link', { name: 'Hosts', exact: true })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Slurm', exact: true })).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: 'Logs', exact: true })).toHaveCount(0);
  });
});
