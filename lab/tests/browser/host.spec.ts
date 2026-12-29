import { expect, test, type Locator, type Page } from '@playwright/test';
import { expand } from '../../../src/data/nodeset';
import type { PackJob, SlurmHosts, SupervisionHostDetail } from '../../../src/data/wire';
import { control } from '../lab';
import { drawnJobs, JDOE, propose, read, saidOf, send, slurmJobs } from './helpers';

// The page of a host on a live site, on the hosts of the lab.

test.use({ httpCredentials: JDOE });

const sections = (page: Page) => page.getByRole('navigation', { name: 'Host sections' });

/** Every line of a console: the viewer draws those in view only, so it is scrolled through. */
const consoleLines = (log: Locator) =>
  log.evaluate(async (scroller) => {
    const drawn = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const lines: string[] = [];
    for (let top = 0; ; top += scroller.clientHeight) {
      scroller.scrollTop = top;
      await drawn();
      // Not the hidden row that the viewer measures.
      const rows = scroller.querySelectorAll<HTMLElement>(
        ':scope > div:not([aria-hidden]) > [data-index]'
      );
      for (const row of rows) lines[Number(row.dataset.index)] = row.textContent!;
      if (top + scroller.clientHeight >= scroller.scrollHeight) {
        return Array.from(lines, (line) => line ?? null);
      }
    }
  });

test('shows the charts of a host, and the GPUs of one that has some', async ({ page }) => {
  /** A curve through two points at least. */
  const CURVE = /^M[^A-Z]+[A-Z]/;
  // On a lab that has just started: two scrapes 15 s apart, then two points 5 s apart.
  const DRAWN = { timeout: 60_000 };
  // The page asks for the power once a minute: one more when its first answer was empty.
  const POWER_DRAWN = { timeout: 90_000 };
  test.setTimeout(210_000);
  await page.goto('hosts/c017/metrics');
  for (const key of ['cpu', 'memory', 'temperature', 'powerW']) {
    const curve = page.locator(`[data-metric="${key}"] .recharts-area-curve`);
    await expect(curve, key).toHaveAttribute('d', CURVE, key === 'powerW' ? POWER_DRAWN : DRAWN);
  }
  // Prometheus has answered, and has no GPU of it: the host has no such page.
  await expect(sections(page).getByRole('link', { name: 'Metrics', exact: true })).toBeVisible();
  await expect(sections(page).getByRole('link', { name: /^GPUs/ })).toHaveCount(0);

  await page.goto('hosts/g042/gpus');
  const gpus = page.getByRole('region', { name: 'GPUs', exact: true });
  const rows = gpus.getByRole('row').filter({ hasText: /^GPU \d/ });
  await expect(rows).toHaveCount(4);
  // Its temperature, its memory of its capacity and its power.
  for (const row of await rows.all()) {
    await expect(row).toContainText(/\d+ °C.*\d+ \/ \d+ GB.*\d+ W/);
  }
  const lines = gpus.locator('[data-gpu-metric="gpuTemperature"] .recharts-area-curve');
  await expect(lines).toHaveCount(4);
});

test('shows the jobs that run on a host, on its Overview and in its Jobs section', async ({
  page,
}) => {
  test.setTimeout(180_000);
  // The node with the most jobs: one that ends leaves others to read.
  const nodes = (await slurmJobs()).running.flatMap((job) => expand(job.nodes));
  const count = new Map<string, number>();
  for (const name of nodes) count.set(name, (count.get(name) ?? 0) + 1);
  const [node] = [...count].reduce((most, one) => (one[1] > most[1] ? one : most));
  // slurmrestd is read at each try: the page, which reads it every 30 s, follows.
  const shows = (table: Locator, most: number) =>
    expect(async () => {
      const on = (await slurmJobs()).running
        .filter((job) => expand(job.nodes).includes(node))
        .sort((a, b) => b.start_time.number! - a.start_time.number!);
      expect(on.length).toBeGreaterThan(0);
      expect(await drawnJobs(table)).toEqual(saidOf(on.slice(0, most)));
    }).toPass({ timeout: 75_000 });

  await page.goto(`hosts/${node}`);
  await shows(page.getByRole('table', { name: `Jobs on ${node}`, exact: true }), 3);
  await sections(page).getByRole('link', { name: /^Jobs/ }).click();
  await shows(page.getByRole('table', { name: 'Jobs on this host' }), 10);
});

test.describe('a node that is reset', () => {
  let reset: string | null = null;
  /**
   * The pack applies a reset a moment after it takes it, and the node answers until then: first no
   * job of it runs, then it has booted.
   */
  async function up(node: string) {
    await expect
      .poll(async () => {
        const path = `operation/api/jobs?host=${node}`;
        const { jobs } = await read<{ jobs: PackJob[] }>(path);
        return jobs.filter(({ state }) => state === 'running');
      })
      .toEqual([]);
    await expect
      .poll(
        async () => {
          const res = await control('expected');
          const { not_answering } = (await res.json()) as { not_answering: string[] };
          return not_answering.includes(node);
        },
        { timeout: 45_000 }
      )
      .toBe(false);
  }

  // The tests share one site: none leaves a node that boots.
  test.afterEach(async () => {
    if (reset !== null) await up(reset);
    reset = null;
  });

  test('keeps the lines its console had, and adds those of the boot', async ({ page }) => {
    test.setTimeout(150_000);
    // A compute node that runs no job: the reset ends none.
    const { hosts } = await read<SlurmHosts>('slurm/api/hosts');
    const idle = hosts.filter((h) => /^c\d+$/.test(h.host) && h.slurm_state === 'idle');
    const node = idle[0]!.host;
    const readOn: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      // Not the page's own address, which ends the same.
      if (url.pathname.endsWith(`/operation/api/hosts/${node}/console`)) readOn.push(url.search);
    });
    await page.goto(`hosts/${node}/console`);
    const log = page.getByRole('log', { name: `Console of ${node}` });
    // The view draws the end of the log: a line with its date, wherever the log has got to.
    await expect(log).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} /);
    const before = await consoleLines(log);
    expect(before).not.toContain(null);

    // Before it is sent: a lost answer must not leave the next test a node that boots.
    reset = node;
    await send('operation/api/power', { hosts: node, action: 'reset' });
    await expect(async () => {
      const lines = await consoleLines(log);
      expect(lines.slice(0, before.length)).toEqual(before);
      const boot = lines.slice(before.length);
      expect(boot.join('\n')).toContain('BIOS initialization');
      expect(boot.at(-1)).toContain(`${node} login:`);
    }).toPass({ timeout: 45_000 });
    // The page read on from where it was, and did not ask for the whole log again.
    expect(readOn.filter((search) => search === '')).toHaveLength(1);
    expect(readOn.filter((search) => search.startsWith('?offset=')).length).toBeGreaterThan(0);
  });
});

test.describe('the probes of a host', () => {
  test.afterEach(() => propose(true));

  test('are listed with their sources, and without them on the packs of today', async ({
    page,
  }) => {
    const { probes: pass } = await read<SupervisionHostDetail>('supervision/api/hosts/c017');
    // The probes of the pass, then its SSH gate and its drift check where it ran them.
    const checks =
      Object.keys(pass!.probes).length + (pass!.ssh === null ? 0 : 1) + (pass!.drift ? 1 : 0);
    expect(checks).toBeGreaterThan(0);
    const panel = page.getByRole('region', { name: 'Probes', exact: true });
    const rows = panel.getByRole('group', { name: 'Probes' }).getByRole('listitem');
    const sources = page.getByRole('region', { name: 'Where the probes come from' });
    await page.goto('hosts/c017/probes');
    await expect(rows).toHaveCount(checks);
    await expect(sources).toBeVisible();

    await propose(false);
    const config = page.waitForResponse((r) => r.url().endsWith('/api/hosts/c017/config'));
    await page.reload();
    expect((await config).status()).toBe(404);
    await expect(rows).toHaveCount(checks);
    await expect(panel).toContainText(`${checks} checks`);
    await expect(sources).toHaveCount(0);
  });
});
