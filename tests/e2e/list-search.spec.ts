import { expect, test } from '@playwright/test';
import { boxes } from './helpers';

// The search of a list is at one place on every page (src/components/table/ListSearch.tsx).

const LISTS = [
  { url: '/operations', name: 'Filter nodes, causes, people' },
  { url: '/operations?tab=journal', name: 'Search the journal' },
  { url: '/hosts', name: 'Search the hosts' },
  { url: '/hosts?tab=racks', name: 'Search the racks' },
  { url: '/hosts?tab=groups', name: 'Search the groups' },
  { url: '/alerts', name: 'Filter alerts' },
  { url: '/alerts?tab=rules', name: 'Search the rules' },
];

for (const { url, name } of LISTS) {
  test(`the search of ${url} ends the line of its filters`, async ({ page }) => {
    for (const width of [2560, 1366, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      const search = page.getByRole('textbox', { name });
      await expect(search).toBeVisible();
      const [field, tabs] = await boxes(page, search, page.getByRole('tablist').first());
      // The tabs are as wide as the page.
      expect(Math.round(field.x + field.width), `${width} px`).toBe(
        Math.round(tabs.x + tabs.width)
      );
      expect(Math.round(field.width), `${width} px`).toBe(
        width === 390 ? Math.round(tabs.width) : 288
      );
      expect(field.height).toBe(36);
      // The whole of its grey text shows.
      const cut = await search.evaluate((el: HTMLInputElement) => {
        const { font, paddingInlineStart, paddingInlineEnd } = getComputedStyle(el);
        const pen = document.createElement('canvas').getContext('2d')!;
        pen.font = font;
        const room = el.clientWidth - parseFloat(paddingInlineStart) - parseFloat(paddingInlineEnd);
        return pen.measureText(el.placeholder).width - room;
      });
      expect(cut, `${width} px`).toBeLessThanOrEqual(0);
    }
  });
}

test('the search stays in its place while hosts are ticked', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/hosts');
  const search = page.getByRole('textbox', { name: 'Search the hosts' });
  const [before] = await boxes(page, search);
  await search.fill('c33');
  const list = page.getByRole('group', { name: 'Host list' });
  await list.getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
  await expect(list.getByText('10 selected')).toBeVisible();
  const [after] = await boxes(page, search);
  expect(after).toEqual(before);
  await expect(search).toHaveValue('c33');
});
