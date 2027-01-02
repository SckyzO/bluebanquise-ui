import { expect, test } from '@playwright/test';
import {
  addNote,
  AKIM,
  cellOfNow as cell,
  endMaintenance,
  JDOE,
  rowsOfNow as rowsOfHost,
  startMaintenance,
} from './helpers';

// Operations > Now on a live site, with a maintenance sent to Supervision.

/** A host of the lab that needs a person, and has a console. */
const HOST = 'c017';
/** Supervision's list of hosts, and the routes of one: both of the operator level. */
const OF_HOSTS = /\/webui\/supervision\/api\/hosts/;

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

  test('reads who put a host in maintenance and why, then its journal and console', async ({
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
    // BBUI has its account on the packs, so it runs the plans. No action goes out from a page yet.
    await expect(page.getByRole('tab')).toHaveText([/^Now/, 'Journal', /^Planned/]);
    await expect(page.getByRole('group', { name: 'Stages' }).getByRole('button')).toHaveText([
      /^Detected/,
      /^Assigned/,
      /^In maintenance/,
    ]);

    await hold(reason);
    // The summary that names the host is read every 30 s.
    await expect(await cell(page, 'Stage')).toHaveText('Maintenance', { timeout: 45_000 });
    await expect(await cell(page, 'What')).toContainText(reason);
    // Not "you": jdoe started it, and nobody has clicked "Assign to me".
    await expect(await cell(page, 'Who')).toHaveText(/started by jdoe$/);
    // The host is drained from the start. Once written down, what is left is a pass later than the
    // note, which comes with the next board, read every 10 s.
    await addNote(HOST, 'Read by the lab test of Now');
    await expect(await cell(page, 'Last update')).toHaveText('step 3 of 6: Probe now', {
      timeout: 25_000,
    });
    // What a viewer must not send.
    expect(requests.filter((path) => OF_HOSTS.test(path))).toContain(
      `/webui/supervision/api/hosts/${HOST}`
    );
    await rowsOfHost(page).click();
    await expect(page.getByRole('dialog')).toContainText('started by jdoe');

    await page.goto(`hosts/${HOST}`);
    const links = page.getByRole('navigation', { name: 'Host sections' });
    await links.getByRole('link', { name: /^Journal/ }).click();
    const lines = page.getByRole('list', { name: `Journal of ${HOST}` }).getByRole('listitem');
    const start = lines.filter({ hasText: reason });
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
    await expect(await cell(page, 'Age')).toHaveText(/^—unknown$/);
    // The hosts in maintenance are asked for as soon as the summary names them: by its next
    // answer, 30 s later, any request would have gone out.
    const seen = summaries;
    await expect.poll(() => summaries, { timeout: 45_000 }).toBeGreaterThan(seen);
    expect(requests.filter((path) => OF_HOSTS.test(path))).toEqual([]);
  });
});
