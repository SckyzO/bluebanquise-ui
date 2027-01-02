import { expect, test, type Page } from '@playwright/test';
import { boxes, cutRackR05, scrollWidths } from './helpers';

// The first row of the Overview: a number a tile, with the bar of what it is made of.

const row = (page: Page) => page.locator('[data-tiles]');
const tiles = (page: Page) => row(page).locator(':scope > *');
const arrow = (page: Page, name: string) =>
  page.getByRole('button', { name: `Numbers of ${name}`, exact: true });

/** The Overview with its six tiles, the last with its two numbers. */
async function open(page: Page, width: number, height: number, path = '/') {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await expect(tiles(page)).toHaveCount(6);
  await expect(tiles(page).last()).toContainText(/\d+\s%.*\d+\s%/);
}

test('the row keeps its height, and the page its screen, when a rack falls at 2 560 px', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const past = () => page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
  const height = async () => Math.round((await boxes(page, row(page)))[0]!.height);
  await open(page, 2560, 1440, '/?director=1');
  await expect.poll(past).toBeLessThanOrEqual(0);
  await expect.poll(height).toBe(190);
  await cutRackR05(page);
  await expect(tiles(page).nth(3)).toContainText('rack r05 is down');
  await expect.poll(height).toBe(190);
  await expect.poll(past).toBeLessThanOrEqual(0);
});

for (const width of [390, 768, 1024, 1400, 1880]) {
  test(`no word leaves its tile, nor a number its sign, at ${width} px`, async ({ page }) => {
    await open(page, width, 900);
    if (width === 390) {
      for (const button of await row(page).getByRole('button').all()) await button.click();
    }
    const past = await tiles(page).evaluateAll((cells) =>
      cells.flatMap((cell) => {
        const inside = cell.getBoundingClientRect();
        return [...cell.querySelectorAll('*')]
          .filter((el) => el.closest('.sr-only') === null && el.getBoundingClientRect().width > 0)
          .filter((el) => el.getBoundingClientRect().right > inside.right - 8)
          .filter((el) => el.children.length === 0 && el.textContent !== '')
          .map((el) => el.textContent);
      })
    );
    expect(past).toEqual([]);
    // "81 %" on one line, as high as the number of the jobs beside it.
    const numbers = row(page).locator('.text-3xl');
    const [jobs] = await boxes(page, numbers.nth(4));
    const share = numbers.nth(5).getByText(/^\d+\s%$/);
    await expect(share).toHaveCount(2);
    for (const { height } of await boxes(page, ...(await share.all()))) {
      expect(height).toBeLessThanOrEqual(jobs!.height + 1);
    }
  });
}

test.describe('on a phone', () => {
  test.use({ hasTouch: true });

  test('an arrow opens the numbers of its tile, and the rest leads to its page', async ({
    page,
  }) => {
    await open(page, 390, 844);
    expect(await scrollWidths(page, 390)).toEqual([]);
    const compute = tiles(page).nth(3);
    await expect(compute.getByText('Working', { exact: true })).toHaveCount(0);
    const button = arrow(page, 'Compute in production');
    const [size] = await boxes(page, button);
    expect(size).toMatchObject({ width: 44, height: 44 });
    await button.tap();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(compute.getByText('Working', { exact: true })).toBeVisible();
    // That tile alone, on the same page.
    await expect(tiles(page).nth(4).getByText('Running', { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    expect(await scrollWidths(page, 390)).toEqual([]);
    await compute.getByRole('link').tap({ position: { x: 20, y: 60 } });
    await expect(page).toHaveURL(/\/slurm$/);
  });
});

test('the keyboard reaches a tile, then its arrow, which Space opens', async ({ page }) => {
  await open(page, 390, 844);
  const alerts = tiles(page).nth(1);
  await alerts.getByRole('link').focus();
  await page.keyboard.press('Tab');
  const button = arrow(page, 'Firing alerts');
  await expect(button).toBeFocused();
  await page.keyboard.press('Space');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(alerts.getByText('Critical', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('on paper the tiles are three in a row, whatever the window', async ({ page }) => {
  await open(page, 1920, 1080);
  const columns = () =>
    row(page).evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(await columns()).toBe(6);
  await page.emulateMedia({ media: 'print' });
  await expect.poll(columns).toBe(3);
  const cells = await boxes(page, ...(await tiles(page).all()));
  expect(new Set(cells.map((b) => Math.round(b.y))).size).toBe(2);
});

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the arrow of a tile leaves no tooltip over the page', async ({ page }) => {
    await page.goto('/');
    const arrow = page.getByRole('button', { name: 'Numbers of Compute in production' });
    await arrow.tap();
    await expect(arrow).toHaveAttribute('aria-expanded', 'true');
    await expect(arrow).toBeFocused();
    await expect(page.locator('[role="tooltip"].opacity-100')).toHaveCount(0);
  });
});
