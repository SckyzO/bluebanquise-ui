// "My nodes", "Racks to look at" and the two in one, at the three sizes of a cluster.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { boxes, openAtSize, scrollWidths, switchRole } from './helpers';

const TITLES = ['My nodes', 'Racks to look at', 'My nodes and racks'];
const card = (page: Page, name: string) =>
  page.getByRole('main').getByRole('region', { name, exact: true });
const rows = (page: Page, name: string) =>
  card(page, name).getByRole('list', { name, exact: true }).getByRole('listitem');

/** A site that has the three on one line. */
const withThem = (page: Page) =>
  page.route('**/config.json', (route) =>
    route.fulfill({ json: { overview: { widgets: [['mine', 'racks', 'mine-racks']] } } })
  );

test.use({ viewport: { width: 2560, height: 1270 } });

test('a person adds them from the drawer, and a name opens its nodes', async ({ page }) => {
  await page.goto('/');
  await expect(card(page, 'What happened')).toBeVisible();
  for (const title of TITLES) await expect(card(page, title)).toHaveCount(0);
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Display' });
  await drawer.getByRole('button', { name: 'Add Racks to look at', exact: true }).click();
  const worst = rows(page, 'Racks to look at').first();
  await expect(worst).toBeVisible();
  await drawer.getByRole('button', { name: 'Done', exact: true }).click();
  await worst.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Hosts' })).toBeVisible();
  expect(new URL(page.url()).searchParams.has('nodes')).toBe(true);
});

test('a viewer has the racks alone, on the whole line', async ({ page }) => {
  await withThem(page);
  await page.goto('/');
  await switchRole(page, 'Viewer');
  await expect(rows(page, 'Racks to look at').first()).toBeVisible();
  await expect(card(page, 'My nodes')).toHaveCount(0);
  await expect(card(page, 'My nodes and racks')).toHaveCount(0);
  const [racks, list] = await boxes(
    page,
    card(page, 'Racks to look at'),
    card(page, 'What needs someone')
  );
  expect(racks.width).toBeGreaterThan(list.width);
});

for (const size of ['Small', 'Medium', 'Large'] as const) {
  for (const width of [2560, 390]) {
    test(`they hold in their place at ${width} px on a ${size} cluster`, async ({ page }) => {
      test.slow(size === 'Large');
      await withThem(page);
      await page.setViewportSize({ width, height: 1270 });
      await openAtSize(page, size);
      for (const title of TITLES) await expect(card(page, title)).toBeVisible();
      // The one rack of the small cluster; five of the others.
      await expect(rows(page, 'Racks to look at')).toHaveCount(size === 'Small' ? 1 : 5);
      if (size === 'Small') {
        await expect(card(page, 'My nodes').getByText('You are on no node')).toBeVisible();
      } else {
        await expect(rows(page, 'My nodes')).toHaveCount(size === 'Medium' ? 2 : 5);
      }
      expect(await scrollWidths(page, width)).toEqual([]);
      if (width === 2560) {
        const [a, b, c] = await boxes(page, ...TITLES.map((title) => card(page, title)));
        expect([b!.y, c!.y]).toEqual([a!.y, a!.y]);
        expect([b!.height, c!.height]).toEqual([a!.height, a!.height]);
      }
    });
  }
}

for (const theme of ['deep-blue', 'light']) {
  for (const width of [1440, 390]) {
    test(`axe finds nothing on them at ${width} px in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(
        (theme) => localStorage.setItem('bbui.appearance', JSON.stringify({ theme })),
        theme
      );
      await withThem(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(rows(page, 'Racks to look at').first()).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    });
  }
}
