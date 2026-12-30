import { expect, test, type Page } from '@playwright/test';
import { AKIM, JDOE, openEveryPage } from './helpers';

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

    // A page may load a module of its own.
    await openEveryPage(page, async () => {
      await expect(page.getByText('Simulated cluster')).toHaveCount(0);
      await expect(page.getByText('Demo', { exact: true })).toHaveCount(0);
    });
    await page.waitForLoadState('networkidle');

    expect(seen.requests.filter((url) => /\/startDemo-/.test(url))).toEqual([]);
    expect(seen.requests.filter((url) => /\/startLive-/.test(url))).toHaveLength(1);
    expect(seen.refused).toEqual([]);
    expect(seen.errors).toEqual([]);
  });

  test('asks Prometheus for the day of the alerts and of the jobs with the Mixed look alone', async ({
    page,
  }) => {
    const seen = follow(page);
    const dayOf = (series: string) => (url: string) => {
      const { pathname, searchParams } = new URL(url);
      return pathname.endsWith('/query_range') && !!searchParams.get('query')?.includes(series);
    };
    const DAY = ['ALERTS{', 'slurm_jobs_running', 'slurm_jobs_pending'].map(dayOf);
    await page.goto('');
    const tiles = page.locator('[data-tiles]').first();
    // Each of the six tiles has its number, and the page has asked for its own charts.
    await expect(tiles.locator('[data-track]')).toHaveCount(7);
    await expect.poll(() => seen.requests.some(dayOf('slurm_cpus_alloc'))).toBe(true);
    expect(seen.requests.filter((url) => DAY.some((isOf) => isOf(url)))).toEqual([]);

    const answers = DAY.map((isOf) => page.waitForResponse((res) => isOf(res.url())));
    await page.getByRole('button', { name: 'Display', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Display' });
    await panel.getByRole('radio', { name: 'Mixed', exact: true }).click();
    for (const answer of answers) expect((await answer).status()).toBe(200);

    const tileOf = (label: string) =>
      tiles.locator(':scope > *').filter({ has: page.getByText(label, { exact: true }) });
    await expect(tileOf('Compute in production').locator('[data-columns]')).toBeVisible();
    await expect(tileOf('Infrastructure OK').locator('[data-marks]')).toBeVisible();
    // The Prometheus of the lab knows one hour at most: too little of the day to draw.
    await expect(tileOf('Firing alerts').locator('[data-track]')).toBeVisible();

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
