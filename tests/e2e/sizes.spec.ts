// The map at the two ends of the sizes: a host has a tile of its own at 20, a rack at 10,000.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { belowFold } from './axe';
import { openAtSize, scrollWidths } from './helpers';

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const views = (region: Locator) => region.getByRole('radiogroup', { name: 'Map view' });
const nav = (page: Page, name: string) =>
  page.locator('aside').getByRole('link', { name, exact: true }).click();
// A page of 10,000 hosts can take a slow runner more than the 5 s of an assertion to draw.
const slow = expect.configure({ timeout: 20_000 });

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
    await slow(
      list.getByRole('table', { name: 'What needs someone' }).locator('tbody tr').first()
    ).toContainText('Rack r202 is down');
    await slow(map.getByRole('button', { name: /^r202, / })).toBeVisible();
    // Each tile is the card that holds its label, the first on the page. The list under them ends
    // the row.
    const tiles = [
      'Issues, nobody on it',
      'Firing alerts',
      'Infrastructure OK',
      'Compute in production',
      'Jobs running',
      'CPU and GPU allocated',
    ].map((label) =>
      page
        .getByRole('main')
        .locator('.rounded-2xl')
        .filter({ has: page.getByText(label, { exact: true }) })
        .first()
    );
    for (const part of [...tiles, list, map]) {
      await slow(part).toBeInViewport({ ratio: 1 });
    }
  });

  test('the whole Overview is on that screen with Bars compact', async () => {
    await page.getByRole('button', { name: 'Display', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Display' });
    await panel.getByRole('radio', { name: 'Bars compact', exact: true }).click();
    await slow(page.getByText('CPU and GPU allocated', { exact: true })).toHaveCount(0);
    await slow(page.getByRole('list', { name: 'What happened' })).toBeVisible();
    await slow.poll(() => belowFold(page)).toBe(0);
    await panel.getByRole('button', { name: "Back to the site's choice" }).click();
    await page.keyboard.press('Escape');
    await slow(panel).toHaveCount(0);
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
        await slow(cell).toHaveText(/^c\[0033-0064\] \(32, r202\)$/);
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
    await slow(focused).toHaveAccessibleName(/^r201, /);
    await page.keyboard.press('ArrowRight');
    await slow(focused).toHaveAccessibleName(/^r202, /);
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Rack r202' });
    await slow(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await slow(panel).toHaveCount(0);
    await slow(line.getByRole('button', { name: /^r202, / })).toBeFocused();
  });

  test('a click on a rack of Slurm puts its nodes in the form', async () => {
    await nav(page, 'Slurm');
    const rack = card(page, 'Node map').getByRole('button', { name: /^r202, / });
    await rack.click();
    await slow(page.getByRole('textbox', { name: 'Nodes' })).toHaveValue('c[0033-0064]');
    await slow(rack).toHaveAttribute('aria-pressed', 'true');
  });

  test('a Pick on a reason puts its nodes in the form of Slurm', async () => {
    await nav(page, 'Slurm');
    const reasons = page.getByRole('table', { name: 'Out of production by reason' });
    const row = reasons.getByRole('row').filter({ hasText: 'Not responding, the whole rack r202' });
    await slow(row).toContainText('c[0033-0064] (32, r202)');
    const pick = row.getByRole('button', { name: 'Pick Rack r202', exact: true });
    const nodes = page.getByRole('textbox', { name: 'Nodes' });
    // The rack that the test before this one may have left in the form is the same.
    await nodes.fill('');
    await pick.click();
    await slow(nodes).toHaveValue('c[0033-0064]');
    await row.getByRole('button', { name: 'Picked Rack r202', pressed: true }).click();
    await slow(nodes).toHaveValue('');
  });

  test('the search of the partitions finds one', async () => {
    await nav(page, 'Slurm');
    const partitions = card(page, 'Partitions');
    const rows = partitions.getByRole('table').locator('tbody tr');
    await slow(rows).toHaveCount(10);
    await partitions.getByPlaceholder('Search a partition').fill('ai-lab');
    await slow(rows).toHaveCount(1);
    await slow(rows).toContainText('ai-lab');
  });

  test('the tables of Slurm have room for every column, on rows of one line', async () => {
    await nav(page, 'Slurm');
    for (const width of [1440, 2560]) {
      await page.setViewportSize({ width, height: 1440 });
      // The button that opens a row is a little higher than a line.
      for (const [name, highest] of [
        ['Out of production by reason', 53],
        ['Partitions by node state', 51],
      ] as const) {
        const table = page.getByRole('table', { name });
        await slow(table).toBeVisible();
        const over = () =>
          table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
        await slow.poll(over, `${name} at ${width} px`).toBeLessThanOrEqual(0);
        const heights = await table
          .locator('tbody tr')
          .evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height));
        for (const height of heights) {
          expect(height, name).toBeGreaterThanOrEqual(48);
          expect(height, name).toBeLessThanOrEqual(highest);
        }
      }
    }
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  test('a long reason of a pending job is cut in its badge, with its count', async () => {
    await nav(page, 'Slurm');
    const reasons = card(page, 'Why jobs wait').getByRole('list', { name: 'By reason' });
    await slow(reasons.getByRole('listitem').first()).toBeVisible();
    for (const width of [390, 2560]) {
      await page.setViewportSize({ width, height: 1440 });
      // The simulator has short reasons: a long one is written in place, and measured at once.
      const over = await reasons.evaluate((list) => {
        const name = list.querySelector<HTMLElement>('[title]')!;
        const short = name.textContent;
        name.textContent = 'x'.repeat(200);
        const right = (el: Element) => el.getBoundingClientRect().right;
        const item = name.closest('li')!;
        const by = {
          list: right(item) - right(list),
          count: right(item.querySelector('b')!) - right(item),
          cut: name.scrollWidth > name.clientWidth,
        };
        name.textContent = short;
        return by;
      });
      expect(over.cut, `${width} px`).toBe(true);
      expect(over.list, `${width} px`).toBeLessThanOrEqual(0);
      expect(over.count, `${width} px`).toBeLessThanOrEqual(0);
    }
  });

  test('the Alerts page is on a screen, and a storm opens with the keyboard', async () => {
    await nav(page, 'Alerts');
    const header = page.locator('[data-group="NodeDown"]');
    await slow(header).toHaveAttribute('aria-expanded', 'false');
    await slow(header).toContainText('whole rack r202 (32), and ');
    await slow.poll(() => belowFold(page)).toBe(0);
    await header.focus();
    await page.keyboard.press('x');
    const table = page.getByRole('table', { name: 'NodeDown alerts' });
    await slow(table.locator('tbody tr')).toHaveCount(10);
    await slow(page.getByText('Rack r202', { exact: true })).toBeVisible();
    // Every column has its room, and a row is one line.
    for (const width of [1024, 1440, 1600, 2560]) {
      await page.setViewportSize({ width, height: 1440 });
      const over = () =>
        table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
      await slow.poll(over, `${width} px`).toBeLessThanOrEqual(0);
      const heights = await table
        .locator('tbody tr')
        .evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height));
      for (const height of heights) {
        expect(height, `${width} px`).toBeGreaterThanOrEqual(48);
        expect(height, `${width} px`).toBeLessThanOrEqual(53);
      }
    }
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  test('a rack is silenced at once from the group', async () => {
    await nav(page, 'Alerts');
    const button = page.getByRole('button', { name: 'Silence rack r202 2 h' });
    const header = page.locator('[data-group="NodeDown"]');
    if ((await header.getAttribute('aria-expanded')) === 'false') await header.click();
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Silence NodeDown on 32 nodes' });
    await slow(dialog.getByRole('radio', { name: '2 h', exact: true })).toBeChecked();
    await dialog.getByRole('textbox', { name: /^Comment/ }).fill('PDU swap');
    await dialog.getByRole('textbox', { name: /^Type 32/ }).fill('32');
    await dialog.getByRole('button', { name: 'Create silence' }).click();
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await slow(button).toBeFocused();
    await slow(page.getByRole('listitem').filter({ has: button }).last()).toContainText('Silenced');
  });

  test('by cause, the rack that is down is the first line', async () => {
    await nav(page, 'Alerts');
    await page.getByRole('radio', { name: 'By cause', exact: true }).click();
    const first = page.locator('[data-group]').first();
    await slow(first).toHaveAttribute('data-group', 'Rack r202 is down');
    await slow(page.locator('li[data-section]').first()).toContainText('c[0033-0064] (32, r202)');
    // A line per cause, whatever the hour its nodes fell at: they are on the screen.
    await slow.poll(() => belowFold(page)).toBe(0);
    // The choice is this browser's: the tests after this one start by name.
    await page.getByRole('radio', { name: 'By name', exact: true }).click();
  });

  test('the sidebar counts the hosts that need a look by state', async () => {
    await page
      .locator('aside')
      .getByRole('link', { name: /^Error \d+$/ })
      .click();
    await slow(page).toHaveURL(/\/hosts\?state=error$/);
    // Both read at once: the cluster goes on, and a host may enter or leave the state.
    const agree = () =>
      page.evaluate(() => {
        const link = document.querySelector<HTMLElement>('aside a[href$="/hosts?state=error"]');
        const inMenu = /\d+$/.exec(link!.innerText)![0];
        const listed = document.querySelector('main h1')!.parentElement!.textContent;
        return listed.startsWith(`Hosts${inMenu} of 10\u00a0000 hosts`);
      });
    await slow.poll(agree).toBe(true);
  });

  test('the rack that is down is on the first page of the racks, whose columns have room', async () => {
    await nav(page, 'Hosts');
    await page.getByRole('tab', { name: /^Racks/ }).click();
    const table = page.getByRole('table', { name: 'Racks' });
    const row = table.getByRole('row').filter({ hasText: 'r202' });
    await slow(row).toContainText('c[0033-0064]');
    await slow(row).toContainText('32 / 32');
    for (const width of [1024, 1400, 1440, 2560]) {
      await page.setViewportSize({ width, height: 1440 });
      await slow(table.getByRole('columnheader', { name: 'Maintenance' })).toHaveCount(
        width < 1400 ? 0 : 1
      );
      const over = () =>
        table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
      await slow.poll(over, `${width} px`).toBeLessThanOrEqual(0);
      // The names of the columns are whole, and a row is one line.
      const cut = await table
        .locator('th *')
        .evaluateAll((all) =>
          all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent)
        );
      expect(cut, `${width} px`).toEqual([]);
      const heights = await table
        .locator('tbody tr')
        .evaluateAll((all) => all.map((tr) => tr.getBoundingClientRect().height));
      for (const height of heights) {
        expect(height, `${width} px`).toBeGreaterThanOrEqual(48);
        expect(height, `${width} px`).toBeLessThanOrEqual(53);
      }
    }
    await row.getByRole('link', { name: 'r202', exact: true }).click();
    await slow(page.getByText('32 of 10\u00a0000 hosts')).toBeVisible();
  });

  test('a rack typed in the search opens its hosts', async () => {
    await nav(page, 'Overview');
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog').getByRole('combobox').fill('r202');
    await slow(page.getByRole('option', { name: /^r202/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await page.keyboard.press('Enter');
    await slow(page.getByText('32 of 10\u00a0000 hosts')).toBeVisible();
    await slow(page.getByRole('table', { name: 'Hosts' }).locator('tbody tr')).toHaveCount(32);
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
      await slow(card(page, region).getByRole('button', { name: /^r202, / })).toBeVisible();
      await slow.poll(() => scrollWidths(page, 390), name).toEqual([]);
    }
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  test('a tile of the map holds what it shows, and stays in its card, at 1 920 px', async () => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await nav(page, 'Overview');
    const map = card(page, 'Cluster map');
    await slow(map.getByRole('button', { name: /^r202, / })).toBeVisible();
    const wrong = () =>
      map.evaluate((region) => {
        const edge = region.getBoundingClientRect().right;
        return [...region.querySelectorAll<HTMLElement>('button[data-unit]')]
          .filter(
            (tile) =>
              tile.getBoundingClientRect().right > edge ||
              [tile, ...tile.querySelectorAll('*')].some((el) => el.scrollWidth > el.clientWidth)
          )
          .map((tile) => tile.dataset.unit);
      });
    await slow.poll(wrong).toEqual([]);
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  const DOTS = /^9\s856 hosts, \d+ out$/;

  test('Dots draws every node of the Overview, and a click on one opens its rack', async () => {
    await nav(page, 'Overview');
    const map = card(page, 'Cluster map');
    await views(map).getByRole('radio', { name: 'Dots' }).click();
    // Iceberg 1 has management hosts alone: the first line is Iceberg 2, and r202 its second rack.
    const line = map.getByRole('img', { name: DOTS }).locator('canvas').first();
    await slow(line).toBeVisible();
    const blank = () =>
      line.evaluate((canvas: HTMLCanvasElement) => {
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        return data.every((value) => value === 0);
      });
    await slow.poll(blank).toBe(false);
    const dot = { position: { x: 22, y: 2 } };
    await line.hover(dot);
    await slow(page.getByRole('tooltip', { name: 'c0033, Error', exact: true })).toBeVisible();
    await line.click(dot);
    const panel = page.getByRole('dialog', { name: 'Rack r202' });
    await slow(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await slow(panel).toHaveCount(0);
  });

  test('the keyboard opens a whole rack from Dots', async () => {
    await nav(page, 'Overview');
    const map = card(page, 'Cluster map');
    await views(map).getByRole('radio', { name: 'Dots' }).click();
    const rack = map.getByRole('button', { name: 'rack r202, whole, error', exact: true });
    await rack.focus();
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Rack r202' });
    await slow(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await slow(panel).toHaveCount(0);
    await slow(rack).toBeFocused();
  });

  test('a click on a dot of Slurm puts its rack in the form', async () => {
    await nav(page, 'Slurm');
    const map = card(page, 'Node map');
    await views(map).getByRole('radio', { name: 'Dots' }).click();
    const nodes = page.getByRole('textbox', { name: 'Nodes' });
    await nodes.fill('');
    const line = map.getByRole('img', { name: DOTS }).locator('canvas').first();
    await line.click({ position: { x: 22, y: 2 } });
    await slow(nodes).toHaveValue('c[0033-0064]');
    const rack = map.getByRole('button', { name: 'rack r202, whole, down', exact: true });
    await slow(rack).toHaveAttribute('aria-pressed', 'true');
    await rack.focus();
    await page.keyboard.press('Enter');
    await slow(nodes).toHaveValue('');
  });

  test('Dots stays in its card at 390 px', async () => {
    for (const [name, region] of [
      ['Slurm', 'Node map'],
      ['Overview', 'Cluster map'],
    ] as const) {
      await page.setViewportSize({ width: 2560, height: 1440 });
      await nav(page, name);
      const map = card(page, region);
      await views(map).getByRole('radio', { name: 'Dots' }).click();
      await page.setViewportSize({ width: 390, height: 844 });
      await slow(map.getByRole('img', { name: DOTS })).toBeVisible();
      await slow.poll(() => scrollWidths(page, 390), name).toEqual([]);
    }
    await page.setViewportSize({ width: 2560, height: 1440 });
  });

  test('the arrows of a table of 400 pages stay in the panel of a plan, at 390 and 2 560 px', async () => {
    await nav(page, 'Operations');
    await page.getByRole('button', { name: 'Plan a maintenance' }).click();
    const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
    await dialog.getByLabel('Nodes').fill('c[1001-5000]');
    await dialog.getByLabel(/^Reason/).fill('PDU swap');
    // In the evening: some of these nodes have a maintenance in the morning.
    const start = dialog.getByRole('combobox', { name: 'Start time' });
    await start.fill('18:00');
    await start.press('Enter');
    await dialog.getByRole('button', { name: 'Plan maintenance' }).click();
    await slow(dialog).toHaveCount(0);
    await page.getByRole('tab', { name: /^Planned/ }).click();
    // The list of a phone has the plan, whatever the week that the calendar shows.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'PDU swap' }).click();
    const panel = page.getByRole('dialog', { name: 'PDU swap' });
    const pages = panel.getByRole('navigation', { name: /^Nodes/ });
    await slow(pages).toBeVisible();

    /** How far what the paging shows goes past the panel's padding, in px: 0 when it is all in. */
    const past = () =>
      pages.evaluate((el) => {
        const right = el.getBoundingClientRect().right;
        const left = el.getBoundingClientRect().left;
        return Math.max(
          0,
          ...[...el.querySelectorAll('button, span')].flatMap((part) => {
            const box = part.getBoundingClientRect();
            return box.width === 0
              ? []
              : [Math.round(box.right - right), Math.round(left - box.left)];
          })
        );
      });
    for (const width of [390, 2560]) {
      await page.setViewportSize({ width, height: 1440 });
      await slow.poll(past, `${width} px, page 1`).toBe(0);
      await expect(pages.getByRole('button', { name: 'Previous page' })).toBeVisible();
      await expect(pages.getByRole('button', { name: 'Next page' })).toBeInViewport({ ratio: 1 });
    }
    // In the middle, where the paging says the most: 1 … 4 5 6 … 400.
    await pages.getByRole('button', { name: 'Page 5', exact: true }).click();
    await expect(pages.getByRole('button', { name: 'Page 6', exact: true })).toBeVisible();
    await slow.poll(past, 'page 5').toBe(0);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await nav(page, 'Overview');
  });

  test('the view chosen is kept across a reload', async () => {
    const bars = views(card(page, 'Cluster map')).getByRole('radio', { name: 'Bars' });
    await bars.click();
    await slow(bars).toBeChecked();
    // The size is not kept: the cluster is back to 488 hosts, which offer the bars too.
    await page.reload();
    await slow(page.getByText(/, 488 hosts$/)).toBeVisible();
    await slow(bars).toBeChecked();
    await openAtSize(page, 'Large');
    await slow(page.getByText(/, 10\s000 hosts$/)).toBeVisible();
    await slow(bars).toBeChecked();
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
  const all = await tiles.all();
  for (const [i, tile] of all.entries()) {
    await expect(tile).toBeVisible();
    await expect(tile).toContainText(said[i]!.split(',')[0]!);
  }
  // The name of a job, as `wrf_run`, not a count of jobs or "no job": in the name of its tile, and
  // on its face.
  const running = said.findIndex((words) => /^c\d\d, OK, [a-z0-9]+(_[a-z]+)+$/.test(words));
  expect(running).toBeGreaterThanOrEqual(0);
  const job = said[running]!.split(', ')[2]!;
  await expect(all[running]!.getByText(job, { exact: true })).toBeVisible();
});

test('at 20 hosts, Slurm drains a node from its row, and keeps the view chosen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openAtSize(page, 'Small', '/slurm');
  const table = page.getByRole('table', { name: 'Slurm nodes' });
  await expect(table.getByRole('row')).toHaveCount(17);
  // No column cut by the side of the card, whose last one has the actions.
  for (const width of [1024, 1400, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table.getByRole('columnheader', { name: 'Since' })).toHaveCount(
      width < 1400 ? 0 : 1
    );
    const over = await table.evaluate(
      (el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth
    );
    expect(over, `${width} px`).toBeLessThanOrEqual(0);
  }

  // The rows by state: an action moves its row, and its button keeps the focus.
  await table.getByRole('button', { name: /^(Sort by )?State/ }).click();
  const row = table.getByRole('row', { name: /^c05/ });
  await row.getByRole('button', { name: 'Drain… c05' }).click();
  const dialog = page.getByRole('dialog', { name: /^Drain c05/ });
  await dialog.getByLabel(/^Reason/).fill('disk swap');
  await dialog.getByRole('button', { name: 'Drain c05', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText('Drained', { timeout: 60_000 });
  await expect(row).toContainText('[jdoe] disk swap');
  await expect(row.getByRole('button', { name: 'Resume c05' })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(row.getByRole('button', { name: 'Drain… c05' })).toBeFocused({ timeout: 60_000 });

  const tiles = page.getByRole('radio', { name: 'Tiles' });
  await tiles.click();
  await expect(card(page, 'Nodes').getByRole('button', { name: /^c05, / })).toBeVisible();
  await page.reload();
  // The size is not kept: 488 hosts have the map alone.
  await expect(page.getByRole('heading', { name: 'Node map' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Nodes view' })).toHaveCount(0);
  await openAtSize(page, 'Small', '/slurm');
  await expect(tiles).toBeChecked();
});
