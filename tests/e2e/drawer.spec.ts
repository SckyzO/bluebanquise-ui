// The drawer of "Display": the lines of the Overview as a person arranges them.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { boxes, scrollWidths } from './helpers';

const button = (page: Page) => page.getByRole('button', { name: 'Display', exact: true });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Display' });
const act = (page: Page, name: string) => drawer(page).getByRole('button', { name, exact: true });
const hidesMap = (page: Page) => drawer(page).getByRole('switch', { name: 'Cluster map' });
const back = (page: Page) => act(page, "Back to the site's choice");
// The drawer has regions too, one a line.
const card = (page: Page, name: string) =>
  page.getByRole('main').getByRole('region', { name, exact: true });
const load = (page: Page) => card(page, 'Load and power');
const happened = (page: Page) => card(page, 'What happened');

async function open(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
  await button(page).click();
  await expect(drawer(page).getByRole('heading', { name: 'Display' })).toBeFocused();
}
/** Whether "Load and power" is beside "What happened", before it or after. */
async function placeOfLoad(page: Page) {
  const [a, b] = await boxes(page, load(page), happened(page));
  if (Math.abs(a.y - b.y) < 1) return a.x < b.x ? 'before' : 'after';
  return a.y < b.y ? 'above' : 'below';
}

test.use({ viewport: { width: 2560, height: 1270 } });

test('the keyboard alone arranges the page, and the focus follows', async ({ page }) => {
  await page.goto('/');
  await expect(happened(page)).toBeVisible();
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(drawer(page).getByRole('heading', { name: 'Display' })).toBeFocused();
  // One line of widgets has nowhere to go: its arrows are off.
  await page.keyboard.press('Tab');
  await expect(hidesMap(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(card(page, 'Cluster map')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(act(page, 'Move Load and power up')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect.poll(() => placeOfLoad(page)).toBe('after');
  await expect(act(page, 'Move Load and power down')).toBeFocused();
  await expect(drawer(page).getByRole('status')).toHaveText('Load and power: line 2, place 2 of 2');
  await page.keyboard.press('Enter');
  await expect.poll(() => placeOfLoad(page)).toBe('below');
  await expect(act(page, 'Move Load and power up')).toBeFocused();

  // The whole line, back above the other.
  await page.keyboard.press('Shift+Tab');
  await expect(act(page, 'Move line 3 up')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => placeOfLoad(page)).toBe('above');
  await expect(act(page, 'Move line 2 down')).toBeFocused();

  // Off the page, and on it again once it is empty.
  for (const name of ['Load and power', 'What happened']) {
    await act(page, `Take ${name} off the page`).focus();
    await page.keyboard.press('Enter');
    await expect(act(page, `Add ${name}`)).toBeFocused();
    await expect(card(page, name)).toHaveCount(0);
  }
  await page.keyboard.press('Enter');
  await expect(happened(page)).toBeVisible();
  await expect(act(page, 'Take What happened off the page')).toBeFocused();

  await back(page).focus();
  await page.keyboard.press('Enter');
  await expect(drawer(page).getByRole('heading', { name: 'Display' })).toBeFocused();
  await expect(back(page)).toBeDisabled();
  await expect.poll(() => placeOfLoad(page)).toBe('before');
  await expect(card(page, 'Cluster map')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test('the page stays in use behind it, and a rack opens above it', async ({ page }) => {
  await open(page);
  const map = card(page, 'Cluster map');
  await map.getByRole('radio', { name: 'Racks', exact: true }).click();
  await map.getByRole('button', { name: /^r01\b/ }).click();
  const rack = page.getByRole('dialog', { name: 'Rack r01' });
  await expect(rack).toBeVisible();
  // What is on top at the middle of its title is the panel of the rack.
  const title = rack.getByRole('heading', { name: 'Rack r01' });
  expect(
    await title.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(rack).toHaveCount(0);
  await expect(drawer(page)).toBeVisible();
});

test('a card that moves is the same one, and not drawn again', async ({ page }) => {
  await open(page);
  // A card that is mounted again is another element, without it.
  await happened(page).evaluate((el) => el.setAttribute('data-seen', ''));
  await act(page, 'Move What happened down').click();
  await expect.poll(() => placeOfLoad(page)).toBe('above');
  await expect(happened(page)).toHaveAttribute('data-seen');
  await act(page, 'Move line 3 up').click();
  await expect.poll(() => placeOfLoad(page)).toBe('below');
  await expect(happened(page)).toHaveAttribute('data-seen');
});

test('the page goes to the line that changes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await expect(happened(page)).not.toBeInViewport();
  await act(page, 'Move What happened up').click();
  await expect(happened(page)).toBeInViewport({ ratio: 0.9 });
});

test('the lines hold after a reload, until the site changes its own', async ({ page }) => {
  let widgets = [['load', 'happened']];
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview: { widgets } } }));
  await open(page);
  await act(page, 'Move What happened down').click();
  await page.reload();
  await expect.poll(() => placeOfLoad(page)).toBe('above');
  widgets = [['happened', 'load']];
  await page.reload();
  await expect.poll(() => placeOfLoad(page)).toBe('after');
  await button(page).click();
  await expect(back(page)).toBeDisabled();
});

test('the list has as many rows as for who opens the page with these lines', async ({ page }) => {
  await open(page);
  const rows = card(page, 'What needs someone').locator('tbody tr');
  await expect(rows).toHaveCount(7);
  for (const name of ['Load and power', 'What happened']) {
    await act(page, `Take ${name} off the page`).click();
  }
  await expect(rows).toHaveCount(10);
  await page.reload();
  await expect(rows).toHaveCount(10);
});

test('on a phone, it has the whole screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const [box] = await boxes(page, drawer(page));
  expect(box).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await act(page, 'Take Load and power off the page').click();
  await expect(act(page, 'Add Load and power')).toBeInViewport({ ratio: 1 });
  expect(await scrollWidths(page, 390)).toEqual([]);
  await act(page, 'Done').click();
  await expect(load(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

for (const theme of ['deep-blue', 'light']) {
  for (const width of [1440, 390]) {
    test(`axe finds nothing with a widget off the page at ${width} px in ${theme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(
        (theme) => localStorage.setItem('bbui.appearance', JSON.stringify({ theme })),
        theme
      );
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await act(page, 'Take What happened off the page').click();
      await expect(act(page, 'Add What happened')).toBeFocused();
      expect(await axeViolations(page)).toEqual([]);
    });
  }
}
