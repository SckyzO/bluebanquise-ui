import { expect, test, type Page } from '@playwright/test';
import { AKIM, endMaintenance, JDOE, startMaintenance } from './helpers';

// Operations > Now on a live site, with a maintenance sent to Supervision.

/** A host of the lab that needs a person, and has a console. */
const HOST = 'c017';
/** Supervision's list of hosts, and the routes of one: both of the operator level. */
const OF_HOSTS = /\/webui\/supervision\/api\/hosts/;

/** The rows of Now that hold the host: a node set may fold its name, which the filter reads. */
const rowsOfHost = (page: Page) => page.getByRole('table', { name: 'Items' }).locator('tbody tr');
/** The cell of a row under a column. */
async function cell(page: Page, column: string) {
  const headers = page.getByRole('table', { name: 'Items' }).getByRole('columnheader');
  const at = (await headers.allTextContents()).indexOf(column);
  expect(at, column).toBeGreaterThanOrEqual(0);
  return rowsOfHost(page).locator('th, td').nth(at);
}

let started = false;
/** Before it is sent: a lost answer must not leave the host in maintenance. */
async function hold(reason: string) {
  started = true;
  await startMaintenance(HOST, reason);
}
// The tests share one site.
test.afterEach(async () => {
  if (!started) return;
  await endMaintenance(HOST);
  started = false;
});

test.describe('an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('reads who put a host in maintenance and why, then its events and console', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Its own each time: the events of the runs before it stay.
    const reason = `memory swap of the lab test ${Date.now()}`;
    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await page.goto(`operations?q=${HOST}`);
    await expect(rowsOfHost(page)).toHaveCount(1);
    await expect(await cell(page, 'Stage')).not.toHaveText('Maintenance');

    await hold(reason);
    // The summary that names the host is read every 30 s.
    await expect(await cell(page, 'Stage')).toHaveText('Maintenance', { timeout: 45_000 });
    await expect(await cell(page, 'What')).toContainText(reason);
    await expect(await cell(page, 'Who')).toHaveText(/you$/);
    // A pass from before the maintenance does not count: no store says the host was repaired.
    await expect(await cell(page, 'Last update')).toHaveText(/^step \d of 5: Probe now$/);
    // What a viewer must not send.
    expect(requests.filter((path) => OF_HOSTS.test(path))).toContain(
      `/webui/supervision/api/hosts/${HOST}`
    );
    await rowsOfHost(page).click();
    await expect(page.getByRole('dialog')).toContainText('started by jdoe');

    await page.goto(`hosts/${HOST}`);
    const links = page.getByRole('navigation', { name: 'Host sections' });
    await links.getByRole('link', { name: /^Events/ }).click();
    const events = page.getByRole('list', { name: `Events of ${HOST}` }).getByRole('listitem');
    const start = events.filter({ hasText: reason });
    await expect(start).toHaveCount(1);
    await expect(start).toContainText('jdoe');

    await links.getByRole('link', { name: 'Console', exact: true }).click();
    const log = page.getByRole('log', { name: `Console of ${HOST}` });
    await expect(log).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} /);
  });
});

test.describe('a viewer', () => {
  test.use({ httpCredentials: AKIM });

  test('has the host on Now with no name, and asks nothing of it', async ({ page }) => {
    test.setTimeout(120_000);
    const requests: string[] = [];
    let summaries = 0;
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    page.on('response', (response) => {
      if (response.url().endsWith('/webui/supervision/api/summary')) summaries += 1;
    });
    await hold('held for the viewer by the lab test');
    await page.goto(`operations?stage=maintenance&q=${HOST}`);
    await expect(rowsOfHost(page)).toHaveCount(1, { timeout: 45_000 });
    await expect(await cell(page, 'Who')).toHaveText(/^—/);
    await expect(await cell(page, 'Age')).toHaveText('unknown');
    // The hosts in maintenance are asked for as soon as the summary names them: by its next
    // answer, 30 s later, any request would have gone out.
    const seen = summaries;
    await expect.poll(() => summaries, { timeout: 45_000 }).toBeGreaterThan(seen);
    expect(requests.filter((path) => OF_HOSTS.test(path))).toEqual([]);
  });
});
