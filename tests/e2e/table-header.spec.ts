import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes, openAtSize } from './helpers';

// The tables that scroll with their page, as only a browser lays them out: their column names and
// the bar of the selected rows stay at the top of what scrolls. The list of Hosts has a frame of
// its own from 1024 px up (hosts.spec.ts).

const names = (table: Locator) => table.getByRole('columnheader').first();

/** What scrolls: `main` from 1024 px up, and under it the box around it. */
const scroller = (page: Page) => {
  const main = page.getByRole('main');
  return page.viewportSize()!.width < 1024 ? main.locator('xpath=..') : main;
};

/** Scrolls the page until `table` starts 60 px over its top. */
async function scrollPast(page: Page, table: Locator) {
  await page.evaluate(async () => void (await document.fonts.ready));
  const box = scroller(page);
  const [top, start] = await boxes(page, box, table);
  const by = Math.round(start.y - top.y + 60);
  await box.evaluate((el, by) => {
    el.scrollTop += by;
  }, by);
  // The page is long enough to get there.
  await expect.poll(async () => Math.round((await boxes(page, table))[0].y - top.y)).toBe(-60);
}

/** How far the top of `el` is under the top of the page, in px. */
async function underTop(page: Page, el: Locator) {
  const [top, box] = await boxes(page, scroller(page), el);
  return Math.abs(box.y - top.y);
}

const PAGES: { name: string; open: (page: Page) => Promise<unknown> }[] = [
  { name: 'Rules', open: (page) => page.goto('/alerts?tab=rules') },
  { name: 'Groups', open: (page) => page.goto('/hosts?tab=groups') },
  { name: 'Racks', open: (page) => page.goto('/hosts?tab=racks') },
  { name: 'Items', open: (page) => page.goto('/operations?tab=now') },
  { name: 'Journal', open: (page) => page.goto('/operations?tab=journal') },
  { name: 'Partitions by node state', open: (page) => page.goto('/slurm') },
  {
    name: 'Slurm nodes',
    open: async (page) => {
      await openAtSize(page, 'Small', '/slurm');
      const views = page.getByRole('radiogroup', { name: 'Nodes view' });
      await views.getByRole('radio', { name: 'Table' }).click();
    },
  },
];

test.describe('at 1440x500', () => {
  test.use({ viewport: { width: 1440, height: 500 } });

  for (const { name, open } of PAGES) {
    test(`the column names of ${name} stay in view as the page scrolls`, async ({ page }) => {
      await open(page);
      const table = page.getByRole('table', { name, exact: true });
      await expect(table).toBeVisible();
      await scrollPast(page, table);
      await expect(names(table)).toBeInViewport({ ratio: 1 });
      expect(await underTop(page, names(table))).toBeLessThanOrEqual(1);
    });
  }

  test('a sort takes the page back to the first row, and leaves the focus', async ({ page }) => {
    await page.goto('/alerts?tab=rules');
    const table = page.getByRole('table', { name: 'Rules', exact: true });
    await scrollPast(page, table);
    const sort = names(table).getByRole('button').first();
    await sort.click();
    await expect(sort).toBeFocused();
    await expect(table.locator('tbody tr').first()).toBeInViewport({ ratio: 1 });
  });
});

test.describe('at 800x700, where the list of Hosts scrolls with the page', () => {
  test.use({ viewport: { width: 800, height: 700 } });

  test('its column names stay in view, under the bar of the selected hosts', async ({ page }) => {
    await page.goto('/hosts');
    const table = page.getByRole('table', { name: 'Hosts', exact: true });
    await expect(table).toBeVisible();
    await scrollPast(page, table);
    expect(await underTop(page, names(table))).toBeLessThanOrEqual(1);

    await table.getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
    const bar = page.locator('[data-selection-bar]');
    await expect(bar.getByText('488 selected')).toBeVisible();
    // The bar pushes the rows down, and may arrive over some frames.
    await expect.poll(() => underTop(page, bar)).toBeLessThanOrEqual(1);
    await expect
      .poll(async () => {
        const [over, under] = await boxes(page, bar, names(table));
        return Math.abs(under.y - (over.y + over.height));
      })
      .toBeLessThanOrEqual(1);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('one box over the cards selects every host the search keeps', async ({ page }) => {
    await page.goto('/hosts?q=c01');
    const list = page.getByRole('group', { name: 'Host list' });
    const cards = list.locator('li[data-row-key]');
    await expect(cards.first()).toBeVisible();
    const shown = await cards.count();
    expect(shown).toBeLessThan(50);
    // Its label: the box that Cosmos draws lies over the input.
    await list.getByText('Select all rows', { exact: true }).click();
    await expect(list.locator('[data-selection-bar]').getByText(`${shown} selected`)).toBeVisible();
  });
});
