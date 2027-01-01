// How the first row of the Overview looks: the five looks at each width, and their part of the
// drawer of "Display". drawer.spec.ts has the lines of widgets.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, belowFold } from './axe';
import { boxes, openAtSize, scrollWidths } from './helpers';

const LOOKS = ['bars', 'rings', 'mixed', 'bars-compact', 'rings-compact'] as const;
type Look = (typeof LOOKS)[number];
const WINDOWS = [
  { width: 2560, height: 1440 },
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
] as const;

const button = (page: Page) => page.getByRole('button', { name: 'Display', exact: true });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Display' });
// Above 1,000 hosts, the map has tiles too.
const row = (page: Page) => page.locator('[data-tiles]').first();

/** The choices of a person who came before, kept as the page keeps them. */
const keep = (page: Page, look: Look, needsRows?: 5 | 10) =>
  page.addInitScript(
    ([look, needsRows]) => {
      const put = (key: string, layout: string, site: string) =>
        localStorage.setItem(`bbui.overview.${key}`, JSON.stringify({ layout, site }));
      put('look', look, 'bars');
      if (needsRows !== undefined) put('needsRows', String(needsRows), 'auto');
    },
    [look, needsRows] as const
  );

/** The reader's own style of the node map, which the tiles follow. */
const keepStyle = (page: Page, preset: 'colorblind' | 'contrast' | 'shapes') =>
  page.addInitScript(
    (preset) =>
      localStorage.setItem(
        'bbui.preferences',
        JSON.stringify({ version: 1, nodeMapStyle: { preset, states: {} } })
      ),
    preset
  );
/** The shape beside the name of each tile, in words. */
const shapesOf = (page: Page) =>
  row(page).evaluate((el) =>
    [...el.querySelectorAll('[data-state-shape]')].map((shape) => shape.getAttribute('aria-label'))
  );

const listRows = (page: Page) =>
  page.getByRole('table', { name: 'What needs someone' }).locator('tbody tr');

/** Every tile has its number, and with Mixed the day that Prometheus gives. */
async function drawn(page: Page, look: Look) {
  await expect(row(page).getByText('Firing alerts', { exact: true })).toBeVisible();
  await expect(row(page).locator('[data-track], [data-columns]').first()).toBeAttached();
  // A phone has the bars, whatever the look.
  if (look !== 'mixed' || page.viewportSize()!.width < 640) return;
  await expect(row(page).locator('[data-curves]')).toBeVisible();
  await expect(row(page).getByText('24 h ago', { exact: true })).toHaveCount(2);
}

/** The page is laid out for its new width: what it draws after a change of size is there a frame later. */
async function resize(page: Page, size: (typeof WINDOWS)[number]) {
  await page.setViewportSize(size);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
}

/** The color that fills each tile, which its label takes too; null for a tile left as it is. */
const fills = (page: Page) =>
  row(page).evaluate((el) =>
    [...el.children].map((tile) => {
      const label = tile.querySelector('.uppercase')!;
      return /\btext-(red|amber|green)-/.exec(label.className)?.[1] ?? null;
    })
  );

/** The words that end past the edge of their tile, or that their own box cuts. */
const outside = (page: Page) =>
  row(page).evaluate((el) =>
    [...el.children].flatMap((tile) => {
      const box = tile.getBoundingClientRect();
      const words = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
      const out: string[] = [];
      for (let n = words.nextNode(); n; n = words.nextNode()) {
        if (!n.textContent?.trim() || n.parentElement?.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        const cut = n.parentElement!.scrollWidth > n.parentElement!.clientWidth;
        const isInline = getComputedStyle(n.parentElement!).display === 'inline';
        if (
          r.right > box.right + 0.5 ||
          r.left < box.left - 0.5 ||
          r.bottom > box.bottom + 0.5 ||
          (cut && !isInline)
        ) {
          out.push(`${n.textContent} (${Math.round(r.right - box.right)} px)`);
        }
      }
      return out;
    })
  );

for (const look of LOOKS) {
  test(`${look}: every word is in its tile, at each width`, async ({ page }) => {
    await keep(page, look);
    await page.goto('/');
    for (const size of WINDOWS) {
      await resize(page, size);
      await drawn(page, look);
      await expect.poll(() => outside(page), `${size.width} px`).toEqual([]);
      expect(await scrollWidths(page, size.width)).toEqual([]);
    }
  });
}

test.describe('at 10,000 hosts', () => {
  test('every word is in its tile, with each look', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WINDOWS[0]);
    await openAtSize(page, 'Large');
    for (const [i, look] of LOOKS.entries()) {
      await button(page).click();
      await panel(page).getByRole('radio').nth(i).click();
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      for (const size of WINDOWS) {
        await resize(page, size);
        await drawn(page, look);
        await expect.poll(() => outside(page), `${look} at ${size.width} px`).toEqual([]);
        expect(await scrollWidths(page, size.width)).toEqual([]);
      }
      await page.setViewportSize(WINDOWS[0]);
    }
  });
});

test.describe('on a screen of 2 560 by 1 440 px', () => {
  test.use({ viewport: WINDOWS[0] });

  for (const [look, needsRows, most] of [
    ['bars', 10, 0],
    ['rings', 10, 0],
    ['bars-compact', 10, 0],
    ['rings-compact', 10, 0],
    ['mixed', 5, 0],
    // Its charts are higher than a bar and its words: this one scrolls a little.
    ['mixed', 10, 27],
  ] as const) {
    test(`${look} with ${needsRows} rows leaves ${most} px of the page below the fold at most`, async ({
      page,
    }) => {
      await keep(page, look, needsRows);
      await page.goto('/');
      await drawn(page, look);
      await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
      await expect(listRows(page)).toHaveCount(needsRows);
      await expect.poll(() => belowFold(page)).toBeLessThanOrEqual(most);
    });
  }

  test('the row keeps its height when the charts of the day come', async ({ page }) => {
    await keep(page, 'mixed');
    // The height at each change of the row, the first one with its bars.
    await page.addInitScript(() => {
      const heights = ((window as unknown as { heights: number[] }).heights = []) as number[];
      new MutationObserver(() => {
        const el = document.querySelector('[data-tiles]');
        if (el?.querySelector('[data-track], [data-columns]')) {
          heights.push(Math.round(el.getBoundingClientRect().height));
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/');
    await drawn(page, 'mixed');
    const heights = await page.evaluate(() => (window as unknown as { heights: number[] }).heights);
    expect([...new Set(heights)]).toHaveLength(1);
  });
});

test.describe('with as many rows as the window holds', () => {
  // A browser window on a screen of 2 560 by 1 440 px.
  test.use({ viewport: { width: 2560, height: 1270 } });

  for (const [look, rows, most] of [
    ['bars', 7, 0],
    ['rings', 7, 0],
    // The map, higher than the list, is what ends under the fold.
    ['mixed', 7, 3],
    ['bars-compact', 8, 0],
    ['rings-compact', 8, 0],
  ] as const) {
    test(`${look} has ${rows} rows, and the page ${most} px below the fold`, async ({ page }) => {
      await keep(page, look);
      // Each number of rows that is painted once the fonts are there.
      await page.addInitScript(() => {
        const painted = ((window as unknown as { painted: number[] }).painted = []) as number[];
        const look = () => {
          const table = document.querySelector('table[aria-label="What needs someone"]');
          const count = table?.querySelectorAll('tbody tr').length ?? 0;
          if (count > 0 && document.fonts.status === 'loaded' && painted.at(-1) !== count) {
            painted.push(count);
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await page.goto('/');
      await drawn(page, look);
      await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
      await expect(listRows(page)).toHaveCount(rows);
      await expect.poll(() => belowFold(page)).toBe(most);
      const painted = await page.evaluate(
        () => (window as unknown as { painted: number[] }).painted
      );
      expect(painted).toEqual([rows]);
    });
  }

  test('the list follows the window, and ends in it in one column', async ({ page }) => {
    await page.goto('/');
    await expect(listRows(page)).toHaveCount(7);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await expect(listRows(page)).toHaveCount(10);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(listRows(page)).toHaveCount(7);
    await expect(page.getByRole('link', { name: '3 more in Operations' })).toBeInViewport({
      ratio: 1,
    });
    await page.setViewportSize({ width: 1440, height: 730 });
    await expect(listRows(page)).toHaveCount(5);
  });

  test('the list settles again for another view of the map', async ({ page }) => {
    // Too low for the page with the marks, the highest of the views.
    await page.setViewportSize({ width: 2560, height: 1150 });
    await page.goto('/');
    const map = page.getByRole('region', { name: 'Cluster map' });
    const view = (name: string) => map.getByRole('radio', { name, exact: true });
    /** The rows of the list, and how far the page goes past the window. */
    const settled = async () => ({
      rows: await listRows(page).count(),
      past: await belowFold(page),
    });
    await expect(view('Marks')).toBeChecked();
    await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
    const before = await settled();
    await view('Bars').click();
    await expect.poll(async () => (await settled()).past).toBeLessThan(before.past);
    const picked = await settled();
    // The same as for who opens the page with this view.
    await page.reload();
    await expect(view('Bars')).toBeChecked();
    await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
    await expect.poll(settled).toEqual(picked);
    expect(picked.rows).toBeLessThan(before.rows);
  });

  test('a number chosen in the panel stays, until Auto', async ({ page }) => {
    await page.goto('/');
    await expect(listRows(page)).toHaveCount(7);
    await button(page).click();
    const rows = panel(page).getByRole('radiogroup', { name: 'Rows in What needs someone' });
    await expect(rows.getByRole('radio', { name: 'Auto' })).toBeChecked();
    await rows.getByRole('radio', { name: '10' }).click();
    await expect(listRows(page)).toHaveCount(10);
    await rows.getByRole('radio', { name: 'Auto' }).click();
    await expect(listRows(page)).toHaveCount(7);
  });
});

test('the shape of a state is clear of the arrow and of the name, in the tile', async ({
  page,
}) => {
  await keepStyle(page, 'colorblind');
  await keep(page, 'bars-compact');
  await page.goto('/');
  for (const size of [...WINDOWS, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await drawn(page, 'bars-compact');
    await expect
      .poll(() => shapesOf(page), `${size.width} px`)
      .toEqual(['Warning', 'Critical', 'Critical', 'Warning']);
    await expect
      .poll(
        () =>
          row(page).evaluate((el) =>
            [...el.children].flatMap((tile) => {
              const shape = tile.querySelector('[data-state-shape]')?.getBoundingClientRect();
              if (shape === undefined) return [];
              const others = [tile.querySelector('button svg'), tile.querySelector('.uppercase')];
              return others.flatMap((other) => {
                const box = other?.getBoundingClientRect();
                const apart =
                  box === undefined ||
                  box.right <= shape.left ||
                  box.left >= shape.right ||
                  box.bottom <= shape.top ||
                  box.top >= shape.bottom;
                return apart ? [] : [tile.textContent];
              });
            })
          ),
        `${size.width} px`
      )
      .toEqual([]);
    expect(await outside(page)).toEqual([]);
  }
});

test('the numbers of the row are on one line with the shapes', async ({ page }) => {
  await keepStyle(page, 'contrast');
  await page.goto('/');
  for (const size of [...WINDOWS, { width: 1880, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await drawn(page, 'bars');
    await expect
      .poll(
        () =>
          row(page).evaluate(
            (el) =>
              new Set(
                [...el.children].map((tile) => {
                  const number = tile.querySelector('.text-3xl')!.getBoundingClientRect();
                  return Math.round(number.top - tile.getBoundingClientRect().top);
                })
              ).size
          ),
        `${size.width} px`
      )
      .toBe(1);
    expect(await outside(page)).toEqual([]);
  }
});

test('the keyboard alone picks a look and turns an option', async ({ page }) => {
  await page.goto('/');
  await button(page).focus();
  await page.keyboard.press('Enter');
  const look = (name: string) => panel(page).getByRole('radio', { name, exact: true });
  await panel(page).getByRole('button', { name: 'Take What happened off the page' }).focus();
  // The widgets that are not on the page, one stop each, then the looks.
  const adds = panel(page).getByRole('button', { name: /^Add / });
  for (let i = 0; i < (await adds.count()); i++) {
    await page.keyboard.press('Tab');
    await expect(adds.nth(i)).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(look('Bars')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(look('Rings')).toBeChecked();
  await expect(row(page).locator('svg[data-track]').first()).toBeVisible();
  const colored = panel(page).getByRole('radiogroup', { name: 'Colored tiles' });
  const color = (name: string) => colored.getByRole('radio', { name, exact: true });
  await page.keyboard.press('Tab');
  await expect(color('All')).toBeFocused();
  await expect.poll(() => fills(page)).toEqual(['amber', 'red', 'red', 'amber', null, null]);
  await page.keyboard.press('ArrowLeft');
  await expect(color('Alerts')).toBeChecked();
  await expect.poll(() => fills(page)).toEqual([null, 'red', null, null, null, null]);
  const option = (name: string) => panel(page).getByRole('switch', { name });
  await page.keyboard.press('Tab');
  await expect(option('CPU and GPU tile')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(row(page).getByText('CPU and GPU allocated', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test('a look holds after a reload, until the way back to that of the site', async ({ page }) => {
  await page.goto('/');
  await button(page).click();
  const back = panel(page).getByRole('button', { name: "Back to the site's choice" });
  await expect(back).toBeDisabled();
  await panel(page).getByRole('radio', { name: 'Rings', exact: true }).click();
  await page.reload();
  await expect(row(page).locator('svg[data-track]').first()).toBeVisible();
  await button(page).click();
  await back.click();
  await expect(row(page).locator('svg[data-track]')).toHaveCount(0);
  await page.reload();
  await drawn(page, 'bars');
  await expect(row(page).locator('svg[data-track]')).toHaveCount(0);
});

test('the panel is inside the window of a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await button(page).click();
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
  await expect(panel(page).getByRole('radio', { name: 'Rings', exact: true })).toHaveCount(0);
  // As wide as their words, not as the drawer.
  for (const name of ['Colored tiles', 'Rows']) {
    const [choice] = await boxes(page, panel(page).getByRole('radiogroup', { name }));
    expect(choice.width, name).toBeLessThan(200);
  }
  expect(await scrollWidths(page, 390)).toEqual([]);
});

test.describe('axe', () => {
  // A color read in the middle of a transition is neither the one before nor the one after.
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  for (const theme of ['deep-blue', 'light', 'dark', 'sand']) {
    test.describe(`in the ${theme} theme`, () => {
      test.beforeEach(async ({ page }) => {
        await page.addInitScript(
          (theme) => localStorage.setItem('bbui.appearance', JSON.stringify({ theme })),
          theme
        );
      });

      // The demo has red and orange tiles, and its small cluster has green ones too.
      for (const [size, colors] of [
        ['Medium', ['amber', 'red']],
        ['Small', ['amber', 'green', 'red']],
      ] as const) {
        for (const width of [1440, 390]) {
          test(`finds nothing on the ${colors.join(', ')} tiles at ${width} px`, async ({
            page,
          }) => {
            await page.setViewportSize({ width, height: 900 });
            if (size === 'Small') await openAtSize(page, size);
            else await page.goto('/');
            await drawn(page, 'bars');
            await expect
              .poll(async () => [...new Set(await fills(page))].filter((c) => c !== null).sort())
              .toEqual(colors);
            expect(await axeViolations(page)).toEqual([]);
          });
        }
      }

      for (const preset of ['colorblind', 'contrast', 'shapes'] as const) {
        for (const width of [1440, 390]) {
          test(`finds nothing on the tiles with ${preset} at ${width} px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await keepStyle(page, preset);
            // It has a tile of each state.
            await openAtSize(page, 'Small');
            await drawn(page, 'bars');
            await expect
              .poll(async () => [...new Set(await shapesOf(page))].sort())
              .toEqual(['Critical', 'OK', 'Warning']);
            expect(await axeViolations(page)).toEqual([]);
          });
        }
      }

      // The other two are for the colors of the tiles alone.
      if (theme === 'dark' || theme === 'sand') return;

      for (const width of [1440, 390]) {
        test(`finds nothing on the panel at ${width} px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await page.goto('/');
          await button(page).click();
          await expect(panel(page)).toBeVisible();
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      // axe.spec.ts has the bars.
      for (const look of LOOKS.slice(1)) {
        for (const width of [1440, 390]) {
          test(`finds nothing on ${look} at ${width} px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await keep(page, look);
            await page.goto('/');
            await drawn(page, look);
            expect(await axeViolations(page)).toEqual([]);
          });
        }
      }
    });
  }
});
