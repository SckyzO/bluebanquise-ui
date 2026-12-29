// The map at the two ends of the sizes: a host has a tile of its own at 20, a rack at 10,000.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openAtSize, scrollWidths } from './helpers';

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const views = (region: Locator) => region.getByRole('radiogroup', { name: 'Map view' });
const nav = (page: Page, name: string) =>
  page.locator('aside').getByRole('link', { name, exact: true }).click();

test.describe('at 10,000 hosts', () => {
  // One page for all of them: making that cluster takes a worker some seconds.
  test.describe.configure({ mode: 'serial', timeout: 90_000 });

  let page: Page;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(90_000);
    page = await browser.newPage({ viewport: { width: 2560, height: 1440 } });
    await openAtSize(page, 'Large');
  });
  test.afterAll(async () => {
    await page.close();
  });

  test('the tiles, the list and the map of the Overview are on a screen of 2 560 by 1 440 px', async () => {
    const list = card(page, 'What needs someone');
    const map = card(page, 'Cluster map');
    await expect(
      list.getByRole('table', { name: 'What needs someone' }).locator('tbody tr').first()
    ).toContainText('Rack r202 is down');
    await expect(map.getByRole('button', { name: /^r202, / })).toBeVisible();
    // The label of each tile, the first of its words on the page. The list under them ends the row.
    const tiles = [
      'Issues, nobody on it',
      'Compute nodes in production',
      'Infrastructure nodes OK',
      'Jobs',
      'CPU allocated',
      'GPU allocated',
    ].map((label) => page.getByRole('main').getByText(label, { exact: true }).first());
    for (const part of [...tiles, list, map]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
  });

  test('the row of the rack that is down says its nodes in full', async () => {
    for (const [width, height] of [
      [2560, 1440],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const [link, table] of [
        ['Operations', 'Items'],
        ['Overview', 'What needs someone'],
      ] as const) {
        await nav(page, link);
        // Now has hundreds of rows, on pages: its filter brings the rack to the first one.
        if (link === 'Operations') {
          await page.getByRole('textbox', { name: 'Filter nodes, causes, people' }).fill('r202');
        }
        const row = page
          .getByRole('table', { name: table })
          .getByRole('row')
          .filter({ hasText: 'Rack r202 is down' });
        const cell = row.getByRole('cell').nth(1);
        await expect(cell).toHaveText(/^c\[0033-0064\] \(32, r202\)$/);
        // What is cut is wider inside than it is: the set, its count, or the cell itself.
        const cut = await cell.evaluate((td) =>
          [td, ...td.querySelectorAll('*')]
            .filter((el) => el.scrollWidth > el.clientWidth)
            .map((el) => `${el.textContent}: ${el.scrollWidth - el.clientWidth} px`)
        );
        expect.soft(cut, `${table} at ${width} px`).toEqual([]);
      }
    }
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  test('the keyboard alone opens a rack, and gets back to its tile', async () => {
    const line = card(page, 'Cluster map').getByRole('group', { name: 'Iceberg 2', exact: true });
    const focused = line.locator('button:focus');
    for (let i = 0; i < 200 && (await focused.count()) === 0; i++) {
      await page.keyboard.press('Tab');
    }
    await expect(focused).toHaveAccessibleName(/^r201, /);
    await page.keyboard.press('ArrowRight');
    await expect(focused).toHaveAccessibleName(/^r202, /);
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Rack r202' });
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(line.getByRole('button', { name: /^r202, / })).toBeFocused();
  });

  test('a click on a rack of Slurm puts its nodes in the form', async () => {
    await nav(page, 'Slurm');
    const rack = card(page, 'Node map').getByRole('button', { name: /^r202, / });
    await rack.click();
    await expect(page.getByRole('textbox', { name: 'Nodes' })).toHaveValue('c[0033-0064]');
    await expect(rack).toHaveAttribute('aria-pressed', 'true');
  });

  test('nothing scrolls sideways at 390 px', async () => {
    for (const [name, region] of [
      ['Slurm', 'Node map'],
      ['Overview', 'Cluster map'],
    ] as const) {
      // The sidebar, at this width, is a drawer: the page is chosen before the window narrows.
      await page.setViewportSize({ width: 2560, height: 1440 });
      await nav(page, name);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(card(page, region).getByRole('button', { name: /^r202, / })).toBeVisible();
      expect(await scrollWidths(page, 390), name).toEqual([]);
    }
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  test('the view chosen is kept across a reload', async () => {
    const bars = views(card(page, 'Cluster map')).getByRole('radio', { name: 'Bars' });
    await bars.click();
    await expect(bars).toBeChecked();
    // The size is not kept: the cluster is back to 488 hosts, which offer the bars too.
    await page.reload();
    await expect(page.getByText(/, 488 hosts$/)).toBeVisible();
    await expect(bars).toBeChecked();
    await openAtSize(page, 'Large');
    await expect(page.getByText(/, 10\s000 hosts$/)).toBeVisible();
    await expect(bars).toBeChecked();
  });
});

test('at 20 hosts, the Overview names each one, and what it runs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAtSize(page, 'Small');
  const tiles = card(page, 'Hosts').getByRole('listitem').getByRole('link');
  await expect(tiles).toHaveCount(20);
  const said = await tiles.evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')!));
  expect(said.map((words) => words.split(',')[0])).toEqual([
    ...['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08', 'c09', 'c10', 'c11', 'c12'],
    ...['g01', 'g02', 'g03', 'g04'],
    ...['login1', 'mg1', 'io1', 'io2'],
  ]);
  for (const tile of await tiles.all()) await expect(tile).toBeVisible();
  // The name of a job, as `wrf_run`, not a count of jobs or "no job".
  expect(said.filter((words) => /^c\d\d, OK, [a-z0-9]+(_[a-z]+)+$/.test(words))).not.toEqual([]);
});
