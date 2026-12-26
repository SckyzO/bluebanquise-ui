import { expect, test, type Page } from '@playwright/test';
import { expand } from '../../../src/data/nodeset';
import { slurmOf } from '../../../src/data/normalize/summaries';
import type { FederatorHosts, SlurmHosts, SupervisionHosts } from '../../../src/data/wire';
import { call, control, HTTP, PASSWORDS } from '../lab';
import { AKIM, JDOE } from './helpers';

// What a live site shows of the packs and the federator, against what the lab's answer.

const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

async function read<T>(path: string): Promise<T> {
  const res = await call(`${HTTP}/webui/${path}`, jdoe);
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function send(path: string, json: unknown): Promise<void> {
  const res = await call(`${HTTP}/webui/${path}`, { ...jdoe, method: 'POST', json });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
}

async function propose(on: boolean): Promise<void> {
  const res = await control('proposed', { on });
  if (res.status !== 200) throw new Error(`proposed: ${res.status} ${await res.text()}`);
}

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

test.describe('an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('sees every host on the map and on Hosts, filtered as Supervision says', async ({
    page,
  }) => {
    // The filtered list may wait for the next summary of the pack, 30 s away.
    test.setTimeout(90_000);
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
    const listed = page.locator('tbody tr td:first-child');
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
    for (const { host, reason } of out) {
      const row = rows.filter({ has: page.getByRole('link', { name: host, exact: true }) });
      await expect(row, host).toContainText(reason || '—');
    }
  });

  // The setting `slurm.timeZone` is what makes the age right: in a browser in UTC, the zone of the
  // lab's Slurm, the test would pass without it.
  test.describe('far from the zone of Slurm', () => {
    test.use({ timezoneId: 'Asia/Tokyo' });

    let drained: string | null = null;
    const stateOf = async (name: string) =>
      (await slurmNodes()).find(({ host }) => host === name)!.state;

    test.afterEach(async () => {
      if (drained === null) return;
      await send('slurm/api/resume', { hosts: drained });
      await expect.poll(() => stateOf(drained!), { timeout: 20_000 }).toBe('ok');
      drained = null;
    });

    test('sees a drain sent to the pack, with its author and its age', async ({ page }) => {
      test.setTimeout(120_000);
      // A node in production that no job has named yet: its row can only be the drain's.
      const { jobs } = await read<{ jobs: { hosts: string }[] }>('slurm/api/jobs');
      const named = new Set(jobs.flatMap(({ hosts }) => expand(hosts)));
      const node = (await slurmNodes())
        .filter(({ host, state }) => state === 'ok' && !named.has(host))
        .at(-1)!.host;
      await page.goto('');
      const actions = rowsOf(page, 'Recent actions');
      const row = actions.filter({ hasText: node });
      await expect(page.getByText(/^Jobs of the .*, with who asked for them$/)).toBeVisible();
      await expect(page.getByText('No data yet from')).toHaveCount(0);
      await expect(row).toHaveCount(0);

      const reason = 'read by the lab test';
      // Before it is sent: a lost answer must not leave the node drained. The pack accepts the
      // resume of a node that is not, and its job fails.
      drained = node;
      await send('slurm/api/drain', { hosts: node, reason });
      // The pack's jobs are read every 30 s.
      await expect(row).toHaveCount(1, { timeout: 45_000 });
      await expect(row).toContainText('Slurm: Drain');
      await expect(row.getByRole('cell', { name: 'jdoe', exact: true })).toBeVisible();

      await nav(page, 'Slurm');
      const outRow = rowsOf(page, 'Out of production').filter({
        has: page.getByRole('link', { name: node, exact: true }),
      });
      await expect(outRow).toContainText(`[jdoe] ${reason}`, { timeout: 45_000 });
      const since = await outRow.locator('time').getAttribute('datetime');
      const age = Date.now() - Date.parse(since!);
      expect(age, since!).toBeLessThan(120_000);
      expect(age, since!).toBeGreaterThan(-5_000);
    });
  });

  test.describe('on the packs of today', () => {
    // The tests share one site.
    test.afterEach(() => propose(true));

    test('has no group tab and no rack, and no error', async ({ page }) => {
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
    const requests: string[] = [];
    const summaries: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    page.on('response', (response) => {
      const [, pack] = /\/webui\/(\w+)\/api\/summary$/.exec(response.url()) ?? [];
      if (pack !== undefined) summaries.push(pack);
    });
    await page.goto('');
    await expect.poll(async () => (await drawn(page)).length).toBe(488);
    await nav(page, 'Hosts');
    await expect(page.getByText(/^488 hosts, \d+ need a look\./)).toBeVisible();
    await expect(column(page, 'Supervision')).toBeVisible();
    // The lists of a pack go out as soon as its summary answers: by the second answer, 30 s later,
    // any would have.
    const answers = (pack: string) => summaries.filter((p) => p === pack).length;
    for (const pack of ['supervision', 'operation', 'slurm']) {
      await expect.poll(() => answers(pack), { timeout: 45_000 }).toBeGreaterThan(1);
    }
    const operators = /^\/webui\/(supervision|operation|slurm)\/api\/(hosts|jobs|groups)/;
    expect(requests.filter((path) => operators.test(path))).toEqual([]);
  });
});
