import { expect, test, type Page } from '@playwright/test';
import { ownReason } from '../../../src/data/normalize/slurmNodes';
import { isDrainSilent, slurmOf } from '../../../src/data/normalize/summaries';
import type { FederatorHosts, SlurmHosts, SupervisionHosts } from '../../../src/data/wire';
import {
  AKIM,
  cellOfNow,
  drain,
  drawnJobs,
  endMaintenance,
  JDOE,
  openEveryPage,
  propose,
  read,
  resume,
  rowsOfNow,
  saidOf,
  slurmJobs,
  startMaintenance,
  unnamedNodes,
} from './helpers';
import { lokiLines } from '../lab';

// What a live site shows of the packs and the federator, against what the lab's answer.

const hostNames = async () =>
  (await read<FederatorHosts>('cluster/api/hosts')).hosts.map(({ host }) => host).sort();
const slurmNodes = async () => (await read<SlurmHosts>('slurm/api/hosts')).hosts;

/** The names of the hosts the cluster map draws: a mark is "c017, OK". */
async function drawn(page: Page): Promise<string[]> {
  const map = page.getByRole('region', { name: 'Cluster map' });
  const labels = await map
    .getByRole('button', { name: /^[\w-]+, / })
    .evaluateAll((marks) => marks.map((mark) => mark.getAttribute('aria-label')!));
  return labels.map((label) => label.split(',')[0]).sort();
}

const nav = (page: Page, name: string) =>
  page.locator('aside').getByRole('link', { name, exact: true }).click();
/** The rows of a table, its header left out. */
const rowsOf = (page: Page, name: string) => page.getByRole('table', { name }).locator('tbody tr');
const column = (page: Page, name: string) => page.getByRole('columnheader', { name });
/** Wide enough for the Supervision column of Hosts, which leaves below 1600 px. */
const widen = (page: Page) => page.setViewportSize({ width: 1920, height: 1080 });

test.describe('an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('sees every host on the map and on Hosts, filtered as Supervision says', async ({
    page,
  }) => {
    // The filtered list may wait for the next summary of the pack, 30 s away.
    test.setTimeout(90_000);
    await widen(page);
    const names = await hostNames();
    expect(names).toHaveLength(488);
    await page.goto('');
    await expect.poll(() => drawn(page)).toEqual(names);

    await nav(page, 'Hosts');
    await expect(page.getByText(/^488 hosts, \d+ need a look$/)).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Hosts.*488/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Groups/ })).toBeVisible();
    await expect(column(page, 'Rack')).toBeVisible();

    await page.getByRole('button', { name: 'Filter Supervision' }).click();
    await page.getByRole('checkbox', { name: 'Error', exact: true }).check();
    await page.keyboard.press('Escape');
    const listed = page.locator('tbody tr td:nth-child(2)');
    // The pack is read at each try: a probe pass may change it, and the page follows within 30 s.
    await expect(async () => {
      const { hosts } = await read<SupervisionHosts>('supervision/api/hosts');
      const failing = hosts.filter(({ state }) => state === 'error').map(({ host }) => host);
      expect(failing.length).toBeGreaterThan(0);
      // One page of the table holds them all.
      expect(failing.length).toBeLessThanOrEqual(50);
      expect((await listed.allInnerTexts()).sort()).toEqual(failing.sort());
    }).toPass({ timeout: 45_000 });
  });

  test('sees the services of the management node, read while their window is open', async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    const ofNode = () => asked.filter((path) => path.endsWith('/supervision/api/hosts/mg1'));
    await page.goto('');
    const word = page.getByRole('button', { name: '6 services OK', exact: true });
    await expect(word).toBeVisible({ timeout: 20_000 });
    expect(ofNode()).toEqual([]);
    await word.click();
    const list = page.getByRole('list', { name: 'On mg1, by Supervision' });
    await expect(list.getByRole('listitem')).toHaveText([
      'sshd runs',
      'httpd runs',
      'slurmctld runs',
    ]);
    expect(ofNode()).not.toEqual([]);
  });

  test('sees the partitions of Slurm and why its nodes are out', async ({ page }) => {
    const nodes = await slurmNodes();
    const partitions = [...new Set(nodes.flatMap((n) => n.partitions))];
    const out = nodes.filter((n) => ['drain', 'down'].includes(slurmOf(n.text)));
    expect(out.length).toBeGreaterThan(0);
    // One page of the table holds them all.
    expect(out.length).toBeLessThanOrEqual(10);

    await page.goto('slurm');
    const header = `^${partitions.length} partitions, read every .+ by the Slurm pack$`;
    await expect(page.getByText(new RegExp(header))).toBeVisible();
    const panel = page.getByRole('region', { name: 'Partitions' });
    for (const partition of partitions) {
      await expect(panel.getByText(partition, { exact: true })).toBeVisible();
    }
    const rows = rowsOf(page, 'Out of production');
    await expect(rows).toHaveCount(out.length);
    for (const { host, reason, text } of out) {
      const row = rows.filter({ has: page.getByRole('link', { name: host, exact: true }) });
      await expect(row, host).toContainText(ownReason(reason) || '—');
      if (isDrainSilent(text)) await expect(row, host).toContainText('Drained not responding');
    }
  });

  test('sees the jobs that slurmrestd gives, those that run and those that wait', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto('slurm');
    const panel = page.getByRole('region', { name: 'Jobs', exact: true });
    // slurmrestd is read at each try: a job starts or ends every few seconds. The relay keeps an
    // answer 15 s, so the page, which reads every 30 s, and the test then have the same one.
    for (const [state, view] of [
      ['running', 'Running'],
      ['pending', 'Pending'],
    ] as const) {
      await panel.getByRole('radio', { name: view }).click();
      const table = panel.getByRole('table', { name: `${view} jobs` });
      await expect(async () => {
        const jobs = await slurmJobs();
        expect(jobs[state].length).toBeGreaterThan(0);
        expect(await panel.innerText()).toContain(
          `${jobs.running.length} running and ${jobs.pending.length} pending, from slurmrestd`
        );
        // The first page of the table, 10 jobs, in the order of slurmrestd.
        expect(await drawnJobs(table)).toEqual(saidOf(jobs[state].slice(0, 10)));
      }).toPass({ timeout: 75_000 });
    }
  });

  // The setting `slurm.timeZone` is what makes the age right: in a browser in UTC, the zone of the
  // lab's Slurm, the test would pass without it.
  test.describe('far from the zone of Slurm', () => {
    test.use({ timezoneId: 'Asia/Tokyo' });

    let drained: string[] = [];
    test.afterEach(async () => {
      await resume(drained);
      drained = [];
    });

    test('sees a drain sent to the pack, with its author and its age', async ({ page }) => {
      test.setTimeout(240_000);
      const nodes = await unnamedNodes(1);
      const [node] = nodes as [string];
      const since = Date.now();
      const reason = `lab once ${since}`;
      await page.goto('');
      const card = page.getByRole('region', { name: 'What happened', exact: true });
      const row = card
        .getByRole('listitem')
        .filter({ hasText: 'Drain' })
        .filter({ has: page.getByRole('link', { name: node, exact: true }) })
        .filter({ hasText: reason });
      await expect(card).toBeVisible();
      await expect(card).not.toContainText('No answer yet from');
      await expect(row).toHaveCount(0);

      // Before it is sent: a lost answer must not leave the node drained.
      drained = nodes;
      await drain(nodes, reason);
      // The pack's jobs are read every 30 s.
      await expect(row).toHaveCount(1, { timeout: 45_000 });
      await expect(row).toContainText('Slurm by jdoe');
      await expect(row).toContainText('Success', { timeout: 45_000 });

      // Loki has the line of that job too: once the page has read it, there is still one row.
      const audited = () => lokiLines(`{app="bluebanquise-slurm-api"} |= "${reason}"`, since);
      await expect.poll(audited, { timeout: 30_000 }).toHaveLength(1);
      const asks = () =>
        page.waitForRequest((r) => r.url().includes('/relay/loki/'), { timeout: 45_000 });
      await (await (await asks()).response())!.finished();
      // The next question comes after the page has drawn that answer.
      await asks();
      await expect(row).toHaveCount(1);

      await nav(page, 'Slurm');
      const outRow = rowsOf(page, 'Out of production').filter({
        has: page.getByRole('link', { name: node, exact: true }),
      });
      await expect(outRow).toContainText(`[jdoe] ${reason}`, { timeout: 45_000 });
      const drainedAt = await outRow.locator('time').getAttribute('datetime');
      const age = Date.now() - Date.parse(drainedAt!);
      expect(age, drainedAt!).toBeLessThan(240_000);
      expect(age, drainedAt!).toBeGreaterThan(-5_000);
    });
  });

  test.describe('on the packs of today', () => {
    /** The host in maintenance, from before it is sent: its answer may be lost. */
    let held: string | null = null;
    // The tests share one site.
    test.afterEach(async () => {
      try {
        if (held !== null) await endMaintenance(held);
      } finally {
        held = null;
        await propose(true);
      }
    });

    test('has every page, and who put a host in maintenance on Now', async ({ page }) => {
      test.setTimeout(120_000);
      await propose(false);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.goto('');
      await openEveryPage(page);

      const host = 'c017';
      const reason = `held on the packs of today ${Date.now()}`;
      held = host;
      await startMaintenance(host, reason);
      await page.goto(`operations?q=${host}`);
      await expect(rowsOfNow(page)).toHaveCount(1);
      // The summary that names the host is read every 30 s.
      await expect(await cellOfNow(page, 'Stage')).toHaveText('Maintenance', { timeout: 45_000 });
      await expect(await cellOfNow(page, 'What')).toContainText(reason);
      await expect(await cellOfNow(page, 'Who')).toHaveText(/started by jdoe$/);
      expect(errors).toEqual([]);
    });

    test('has no group tab and no rack, and no error', async ({ page }) => {
      await widen(page);
      await propose(false);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        // The browser writes each 404 itself: this one is how the pack says it has no groups.
        if (message.location().url.endsWith('/webui/supervision/api/groups')) return;
        errors.push(`${message.text()} ${message.location().url}`);
      });
      const groups = page.waitForResponse((r) => r.url().endsWith('/webui/supervision/api/groups'));
      await page.goto('hosts');
      expect((await groups).status()).toBe(404);
      await expect(page.getByText(/^488 hosts, \d+ need a look$/)).toBeVisible();
      await expect(column(page, 'Supervision')).toBeVisible();
      await expect(page.getByRole('tab')).toHaveCount(0);
      await expect(column(page, 'Rack')).toHaveCount(0);

      await nav(page, 'Overview');
      await expect.poll(async () => (await drawn(page)).length).toBe(488);
      await nav(page, 'Slurm');
      await expect(page.getByText(/ by the Slurm pack$/)).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
});

test.describe('a viewer', () => {
  test.use({ httpCredentials: AKIM });

  test('sees the map and the hosts, and asks no route of the operator level', async ({ page }) => {
    test.setTimeout(90_000);
    await widen(page);
    const requests: string[] = [];
    const summaries: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    page.on('response', (response) => {
      const [, pack] = /\/webui\/(\w+)\/api\/summary$/.exec(response.url()) ?? [];
      if (pack !== undefined) summaries.push(pack);
    });
    await page.goto('');
    await expect.poll(async () => (await drawn(page)).length).toBe(488);
    // Loki is not one of a viewer's services: the window says why.
    await page.getByRole('button', { name: '5 services OK', exact: true }).click();
    const services = page.getByRole('dialog', { name: 'Services' });
    await expect(services.getByRole('listitem').filter({ hasText: 'Loki' })).toContainText(
      'For operators only'
    );
    await expect(services).not.toContainText('by Supervision');
    await page.keyboard.press('Escape');
    await expect(services).toHaveCount(0);
    await nav(page, 'Hosts');
    await expect(page.getByText(/^488 hosts, \d+ need a look\./)).toBeVisible();
    await expect(column(page, 'Supervision')).toBeVisible();
    // The lists of a pack go out as soon as its summary answers: by the second answer, 30 s later,
    // any would have.
    const answers = (pack: string) => summaries.filter((p) => p === pack).length;
    for (const pack of ['supervision', 'operation', 'slurm']) {
      await expect.poll(() => answers(pack), { timeout: 45_000 }).toBeGreaterThan(1);
    }
    const operators =
      /^\/webui\/((supervision|operation|slurm)\/api\/(hosts|jobs|groups)|bbui\/relay\/(loki|slurmrestd)\/)/;
    expect(requests.filter((path) => operators.test(path))).toEqual([]);
  });
});
