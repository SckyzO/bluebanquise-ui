// "My nodes", "Rack health" and the two in one, at the three sizes of a cluster.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { boxes, cutRackR05, openAtSize, scrollWidths, switchRole } from './helpers';

const TITLES = ['My nodes', 'Rack health', 'Nodes and racks'];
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
  await page.getByRole('button', { name: 'Add widget', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Widgets' });
  await drawer.getByRole('button', { name: 'Add Rack health', exact: true }).click();
  const worst = rows(page, 'Rack health').first();
  await expect(worst).toBeVisible();
  await drawer.getByRole('button', { name: 'Close drawer' }).click();
  await worst.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Hosts' })).toBeVisible();
  expect(new URL(page.url()).searchParams.has('nodes')).toBe(true);
});

test('a viewer has the racks alone, on the whole line', async ({ page }) => {
  await withThem(page);
  await page.goto('/');
  await switchRole(page, 'Viewer');
  await expect(rows(page, 'Rack health').first()).toBeVisible();
  await expect(card(page, 'My nodes')).toHaveCount(0);
  await expect(card(page, 'Nodes and racks')).toHaveCount(0);
  const [racks, list] = await boxes(
    page,
    card(page, 'Rack health'),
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
      await expect(rows(page, 'Rack health')).toHaveCount(size === 'Small' ? 1 : 5);
      if (size === 'Small') {
        await expect(card(page, 'My nodes').getByText('No node is assigned to you')).toBeVisible();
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

for (const width of [2560, 390]) {
  test(`the bars of the racks start and end together at ${width} px`, async ({ page }) => {
    await withThem(page);
    await page.goto('/?director=1');
    await cutRackR05(page);
    await page.setViewportSize({ width, height: 1270 });
    for (const title of TITLES.slice(1)) {
      const lines = card(page, title)
        .getByRole('listitem')
        .filter({ has: page.getByRole('img') });
      await expect(lines.filter({ hasText: /\d\d errors/ })).not.toHaveCount(0);
      const edges = await lines.evaluateAll((items) =>
        items.map((item) => {
          const bar = item.querySelector('[role="img"]')!.getBoundingClientRect();
          const text = item.lastElementChild!;
          const words = document.createRange();
          words.selectNodeContents(text);
          const { width, right } = words.getBoundingClientRect();
          return { start: bar.left, end: bar.right, width, right };
        })
      );
      const different = (key: keyof (typeof edges)[number]) =>
        new Set(edges.map((edge) => Math.round(edge[key]))).size;
      expect(different('width'), 'texts of several lengths').toBeGreaterThan(1);
      expect([different('start'), different('end'), different('right')]).toEqual([1, 1, 1]);
    }
  });
}

test('a bar stays long enough to read beside a long name, on a phone', async ({ page }) => {
  await withThem(page);
  await page.setViewportSize({ width: 390, height: 1270 });
  await page.goto('/');
  for (const title of TITLES.slice(1)) {
    const list = card(page, title)
      .getByRole('list')
      .filter({ has: page.getByRole('img') });
    await expect(list).toBeVisible();
    // No rack of the demo has such a name, nor nodes in three states.
    const widths = await list.evaluate((el) => {
      el.style.setProperty('--name', '5.5rem');
      for (const item of el.children)
        item.lastElementChild!.textContent = '12 errors, 10 maint., 9 unknown of 32';
      return [...el.querySelectorAll('[role="img"]')].map(
        (bar) => bar.getBoundingClientRect().width
      );
    });
    expect(Math.min(...widths), title).toBeGreaterThanOrEqual(48);
  }
  expect(await scrollWidths(page, 390)).toEqual([]);
});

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
      await expect(rows(page, 'Rack health').first()).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    });
  }
}
