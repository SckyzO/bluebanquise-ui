// The lines of the Overview that a site writes in its config.json.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, belowFold } from './axe';
import { boxes, scrollWidths } from './helpers';

/** Opens the Overview of a site whose config.json says this of it. */
async function openWith(page: Page, overview: object) {
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview } }));
  await page.goto('/');
  await expect(card(page, 'What needs someone').locator('tbody tr').first()).toBeVisible();
}
const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test.use({ viewport: { width: 2560, height: 1270 } });

test('a line has one widget on the whole width, and its own height', async ({ page }) => {
  await openWith(page, { widgets: [['happened'], ['load']] });
  const list = page.getByRole('list', { name: 'What happened' });
  await expect(list).toBeVisible();
  await expect(card(page, 'What happened, scrollable')).toHaveCount(0);
  const [happened, load, end] = await boxes(
    page,
    card(page, 'What happened'),
    card(page, 'Load and power'),
    list
  );
  expect(load.width).toBeCloseTo(happened.width, 0);
  expect(load.y).toBeGreaterThan(happened.y + happened.height);
  // The whole of its list is in the card.
  expect(end.y + end.height).toBeLessThanOrEqual(happened.y + happened.height + 1);
});

test('the widgets of a line keep the order of the site, in line with the map', async ({ page }) => {
  await openWith(page, { widgets: [['happened', 'load']] });
  const [happened, load] = await boxes(
    page,
    card(page, 'What happened'),
    card(page, 'Load and power')
  );
  expect(load.x).toBeGreaterThan(happened.x + happened.width);
  expect(load.width / happened.width).toBeCloseTo(3 / 2, 1);
  expect(happened.height).toBeCloseTo(load.height, 0);
});

for (const [width, height] of [
  [2560, 1270],
  [1440, 900],
  [390, 844],
] as const) {
  test(`without the map, the list has the whole page at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route('**/config.json', (route) =>
      route.fulfill({ json: { overview: { map: false } } })
    );
    await page.goto('/');
    await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
    await expect(card(page, 'Cluster map')).toHaveCount(0);
    const [tiles, needs] = await boxes(
      page,
      page.locator('[data-tiles]'),
      card(page, 'What needs someone')
    );
    expect(needs.width).toBeCloseTo(tiles.width, 0);
    expect(await scrollWidths(page, width)).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
  });
}

test('without the map, the list has the most rows with which the page fits', async ({ page }) => {
  await openWith(page, { map: false });
  const rows = card(page, 'What needs someone').locator('tbody tr');
  await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
  await expect.poll(() => belowFold(page)).toBe(0);
  const count = await rows.count();
  expect(count).toBeGreaterThanOrEqual(5);
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect(rows).toHaveCount(10);
});

test('a page without widgets has its ten rows, and a fault is said', async ({ page }) => {
  await openWith(page, { widgets: [['disk']] });
  await expect(card(page, 'What needs someone').locator('tbody tr')).toHaveCount(10);
  await expect(card(page, 'Load and power')).toHaveCount(0);
  await expect(
    page.getByText(
      'config.json has faults in overview.widgets ("disk" is not a widget): the rest stays.'
    )
  ).toBeVisible();
});
