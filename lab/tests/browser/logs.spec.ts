import { expect, test, type Page } from '@playwright/test';
import { logLevelOf } from '../../../src/data/logLevels';
import { fold } from '../../../src/data/nodeset';
import { lokiLines } from '../lab';
import { drain, drawnLines, JDOE, resume, unnamedNodes } from './helpers';

// What an operator reads of Loki: what was done through the packs, and the lines of the Logs page.
// Loki keeps its lines when the world is reset, so each test looks for a text of its own.

test.use({ httpCredentials: JDOE });

let drained: string[] = [];
test.afterEach(async () => {
  await resume(drained);
  drained = [];
});

/** Drains nodes, which `afterEach` resumes even when the answer is lost. */
async function drainFor(nodes: string[], reason: string) {
  drained = nodes;
  await drain(nodes, reason);
}

/** The line of the drain with that reason, in the Journal of a host. */
const inJournal = (page: Page, host: string, reason: string) =>
  page
    .getByRole('list', { name: `Journal of ${host}` })
    .getByRole('listitem')
    .filter({ hasText: `reason: ${reason}` });

test('shows a drain in What happened of the Overview, then in the Journal of its host', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const [node] = (await unnamedNodes(1)) as [string];
  const reason = `lab feed ${Date.now()}`;
  await page.goto('');
  const feed = page.getByRole('list', { name: 'What happened', exact: true });
  await expect(feed).toBeVisible();

  await drainFor([node], reason);
  const row = feed.getByRole('listitem').filter({ hasText: reason });
  // Its job, whose list is read every 30 s, or its line in Loki.
  await expect(row).toHaveCount(1, { timeout: 45_000 });
  await expect(row).toContainText('Slurm by jdoe');
  await row.getByRole('link', { name: node, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: node })).toBeVisible();
  await expect(inJournal(page, node, reason)).toHaveCount(1);
  await expect(inJournal(page, node, reason)).toContainText('jdoe');
});

test('shows a drain of two hosts in the Journal of each', async ({ page }) => {
  test.setTimeout(60_000);
  const nodes = await unnamedNodes(2);
  const reason = `lab pair ${Date.now()}`;
  const since = Date.now();
  await drainFor(nodes, reason);
  // In Loki before the pages open: their first read has it.
  await expect
    .poll(() => lokiLines(`{app="bluebanquise-slurm-api"} |= "${reason}"`, since), {
      timeout: 30_000,
    })
    .toHaveLength(1);
  for (const node of nodes) {
    await page.goto(`hosts/${node}/journal`);
    await expect(inJournal(page, node, reason), node).toHaveCount(1);
    await expect(inJournal(page, node, reason), node).toContainText('jdoe');
  }
});

test('shows the lines of ten hosts, a unit and a level alone, and opens them in Explore', async ({
  page,
}) => {
  // The unit and the level that the most compute nodes wrote with, and ten of those nodes at most.
  const lines = await lokiLines('{job="syslog", host=~"c[0-9]+"}', Date.now() - 20 * 60_000);
  const wrote = new Map<string, Set<string>>();
  for (const { labels } of lines) {
    const key = `${labels.app} ${labels.level}`;
    wrote.set(key, (wrote.get(key) ?? new Set()).add(labels.host!));
  }
  const [key, hosts] = [...wrote].sort((a, b) => b[1].size - a[1].size)[0]!;
  const [unit, level] = key.split(' ') as [string, string];
  const others = [...new Set(lines.map(({ labels }) => labels.host!))].filter((h) => !hosts.has(h));
  // Not every host that wrote with them, so that the page has something to leave out.
  const names = [...[...hosts].slice(0, Math.min(9, hosts.size - 1)), ...others].slice(0, 10);
  expect(names).toHaveLength(10);
  const asked = (labels: Record<string, string>) =>
    names.includes(labels.host!) && labels.app === unit && labels.level === level;
  const expected = lines.filter(({ labels }) => asked(labels)).length;
  expect(expected).toBeGreaterThan(0);
  expect(expected).toBeLessThan(lines.length);

  const filters = { host: fold(names), unit, level: logLevelOf(level)!, range: '30m' };
  await page.goto(`logs?${new URLSearchParams(filters)}`);
  const status = page.getByRole('status', { name: 'Lines shown' });
  await expect(status).toContainText(/^(Times in UTC\. )?[1-9]\d* newest lines? of/);
  const shown = Number(/(\d+) newest/.exec((await status.textContent())!)![1]);
  expect(shown).toBeGreaterThanOrEqual(Math.min(expected, 400));
  const drawn = await drawnLines(page.getByRole('log', { name: 'Host logs' }));
  expect(drawn.length).toBeGreaterThan(0);
  for (const line of drawn) {
    expect(line.level).toBe(logLevelOf(level));
    expect(names.filter((name) => line.text.includes(`${name}${unit}: `))).toHaveLength(1);
  }

  const link = /^http:\/\/grafana:3000\/explore\?/;
  await page.context().route(link, (route) => route.fulfill({ body: 'Explore' }));
  const opened = page.context().waitForEvent('page');
  await page.getByRole('button', { name: 'Open in Explore' }).click();
  const explore = await opened;
  await explore.waitForURL(link);
  const panes = JSON.parse(new URL(explore.url()).searchParams.get('panes')!) as {
    a: { queries: { expr: string }[] };
  };
  expect(panes.a.queries).toHaveLength(1);
  const { expr } = panes.a.queries[0]!;
  expect(/host=~"([^"]*)"/.exec(expr)![1]!.split('|').sort()).toEqual([...names].sort());
  expect(expr).toContain(`app="${unit}"`);
  expect(/\| level=~"\(\?i\)([^"]*)"/.exec(expr)![1]!.split('|')).toContain(level);
});

test('shows a line written after the page opened, without a reload', async ({ page }) => {
  test.setTimeout(60_000);
  const reason = `lab follow ${Date.now()}`;
  const nodes = await unnamedNodes(1);
  await page.goto(`logs?${new URLSearchParams({ contains: reason })}`);
  await expect(page.getByText('No line matches these filters')).toBeVisible();
  const loads: string[] = [];
  page.on('load', () => loads.push(page.url()));

  await drainFor(nodes, reason);
  const log = page.getByRole('log', { name: 'Host logs' });
  await expect(log).toContainText(`reason: ${reason}`, { timeout: 20_000 });
  expect(await drawnLines(log)).toHaveLength(1);
  expect(loads).toEqual([]);
});
