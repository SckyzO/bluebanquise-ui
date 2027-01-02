// The drawer of "Add widget": what a person adds to the Overview, and the lines as they arrange them.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { boxes, scrollWidths } from './helpers';

/** "Add" alone on a phone. */
const button = (page: Page) => page.getByRole('button', { name: /^Add( widget)?$/ });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Widgets' });
const act = (page: Page, name: string) => drawer(page).getByRole('button', { name, exact: true });
const hidesMap = (page: Page) => drawer(page).getByRole('switch', { name: 'Cluster map' });
const back = (page: Page) => act(page, 'Reset');
// The drawer has regions too, one a line.
const card = (page: Page, name: string) =>
  page.getByRole('main').getByRole('region', { name, exact: true });
const load = (page: Page) => card(page, 'Load and power');
const happened = (page: Page) => card(page, 'What happened');

async function open(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
  await button(page).click();
  await expect(drawer(page).getByRole('heading', { name: 'Widgets' })).toBeFocused();
}
/** Whether "Load and power" is beside "What happened", before it or after. */
async function placeOfLoad(page: Page) {
  const [a, b] = await boxes(page, load(page), happened(page));
  if (Math.abs(a.y - b.y) < 1) return a.x < b.x ? 'before' : 'after';
  return a.y < b.y ? 'above' : 'below';
}

/** Whether the two cards are on one row, in this order. */
async function isBeside(page: Page, first: Locator, second: Locator) {
  const [a, b] = await boxes(page, first, second);
  return Math.abs(a.y - b.y) < 1 && a.x < b.x;
}

test.use({ viewport: { width: 2560, height: 1270 } });

test('the keyboard alone arranges the page, and the focus follows', async ({ page }) => {
  await page.goto('/');
  await expect(happened(page)).toBeVisible();
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(drawer(page).getByRole('heading', { name: 'Widgets' })).toBeFocused();
  // The cross, then the list: a stop for "Add" and one for its arrow.
  await page.keyboard.press('Tab');
  await expect(act(page, 'Close drawer')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(act(page, 'Add Load')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(act(page, 'Where to add Load')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  // Then the page. One line of widgets has nowhere to go: its arrows are off.
  await hidesMap(page).focus();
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
  await act(page, 'Add What happened').press('Enter');
  await expect(happened(page)).toBeVisible();
  await expect(act(page, 'Take What happened off the page')).toBeFocused();

  await back(page).focus();
  await page.keyboard.press('Enter');
  await expect(drawer(page).getByRole('heading', { name: 'Widgets' })).toBeFocused();
  await expect(back(page)).toBeDisabled();
  await expect.poll(() => placeOfLoad(page)).toBe('before');
  await expect(card(page, 'Cluster map')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test('after a click on "Add", one Escape closes the drawer', async ({ page }) => {
  await open(page);
  await act(page, 'Add Power').click();
  await expect(act(page, 'Move Power up')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveCount(0);
});

test('a widget goes after the others, or on a new line, and stays after a reload', async ({
  page,
}) => {
  await open(page);
  await act(page, 'Add Power').click();
  await expect(act(page, 'Move Power up')).toBeFocused();
  await expect.poll(() => isBeside(page, happened(page), card(page, 'Power'))).toBe(true);

  // The arrow of "Add", from the keyboard.
  await act(page, 'Where to add Storage').focus();
  await page.keyboard.press('Enter');
  const choice = (name: RegExp) => page.getByRole('menuitem', { name });
  await expect(choice(/^At the end of line 2/)).toBeDisabled();
  await expect(choice(/^On a new line/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Storage')).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(act(page, 'Move Storage up')).toBeFocused();
  await act(page, 'Where to add Load').click();
  await choice(/^At the end of line 3/).click();
  await expect.poll(() => isBeside(page, card(page, 'Storage'), card(page, 'Load'))).toBe(true);
  await act(page, 'Take What happened off the page').click();

  const lines = async () => {
    await expect(happened(page)).toHaveCount(0);
    expect(await isBeside(page, load(page), card(page, 'Power'))).toBe(true);
    expect(await isBeside(page, card(page, 'Storage'), card(page, 'Load'))).toBe(true);
  };
  await lines();
  await page.reload();
  await expect(card(page, 'Storage')).toBeVisible();
  await lines();
});

test('one range and one pause for the three cards, and the range is the default', async ({
  page,
}) => {
  const widgets = [['load'], ['allocated', 'power']];
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview: { widgets } } }));
  await page.goto('/');
  const cards = [load(page), card(page, 'Load'), card(page, 'Power')];
  const range = (of: Locator, label: string) =>
    of.getByRole('button', { name: `Time range: ${label}`, exact: true });
  await range(cards[1]!, 'Last 30 minutes').click();
  await page.getByRole('menuitemradio', { name: 'Last 6 hours' }).click();
  for (const one of cards) await expect(range(one, 'Last 6 hours')).toBeVisible();
  await expect(page).toHaveURL(/[?&]range=6h/);
  await expect(page.getByRole('application', { name: /last 6 hours/ })).toHaveCount(4);

  await cards[2]!.getByRole('button', { name: 'Pause' }).click();
  for (const one of cards) await expect(one.getByRole('button', { name: 'Resume' })).toBeVisible();

  await range(cards[0]!, 'Last 6 hours').click();
  await page.getByRole('menuitem', { name: /^Make it my default/ }).click();
  // Another session: nothing in the URL.
  await page.goto('/');
  await expect(range(cards[0]!, 'Last 6 hours')).toBeVisible();
});

test('on a phone, another range or a pause leaves the cards where they are', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const widgets = [['load'], ['allocated', 'power']];
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview: { widgets } } }));
  await page.goto('/');
  const cards = [load(page), card(page, 'Load'), card(page, 'Power')];
  const parts = cards.flatMap((one) => [
    one,
    one.getByRole('heading', { level: 2 }),
    one.getByRole('button', { name: /^Time range: / }),
    one.getByRole('button', { name: /^(Pause|Resume)$/ }),
  ]);
  /** From the top of the first card, since a click scrolls the page. */
  const tops = async () => {
    const all = await boxes(page, ...parts);
    return all.map(({ y }) => Math.round(y - all[0]!.y));
  };
  const range = cards[1]!.getByRole('button', { name: /^Time range: / });
  await expect(range).toHaveText('Last 30 minutes');
  await expect(page.getByRole('application', { name: /last 30 minutes/ })).toHaveCount(4);
  const before = await tops();
  for (const [at, title] of before.filter((_, i) => i % 4 === 1).entries()) {
    expect(before[at * 4 + 2]).toBeGreaterThan(title + 20);
  }
  await range.click();
  await page.getByRole('menuitemradio', { name: 'Last 6 hours' }).click();
  await expect(range).toHaveText('Last 6 hours');
  await expect(page.getByRole('application', { name: /last 6 hours/ })).toHaveCount(4);
  expect(await tops()).toEqual(before);
  await cards[2]!.getByRole('button', { name: 'Pause' }).click();
  await expect(cards[0]!.getByRole('button', { name: 'Resume' })).toBeVisible();
  expect(await tops()).toEqual(before);
});

test('the two columns scroll apart, and a narrow window has one', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await expect.poll(async () => (await boxes(page, drawer(page)))[0].width).toBe(720);
  const headings = (name: string) => drawer(page).getByRole('heading', { name, exact: true });
  for (const name of ['Load', 'Power', 'Storage']) await act(page, `Add ${name}`).click();
  // What was added is in sight, and the list has not moved away.
  await expect(act(page, 'Take Storage off the page')).toBeInViewport({ ratio: 1 });
  await expect(headings('Add')).toBeInViewport();
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(headings('Add')).toHaveCount(0);
  await expect(headings('Not on the page')).toBeVisible();
  expect(await scrollWidths(page, 700)).toEqual([]);
});

test('the page stays in use behind it, and a rack opens above it', async ({ page }) => {
  // Wide enough for the map to be in sight beside the drawer.
  await page.setViewportSize({ width: 3840, height: 1270 });
  await open(page);
  const map = card(page, 'Cluster map');
  await map.getByRole('radio', { name: 'Racks', exact: true }).click();
  await map.getByRole('button', { name: /^r01\b/ }).click();
  const rack = page.getByRole('dialog', { name: 'Rack r01' });
  await expect(rack).toBeVisible();
  // Once it has slid in, what is on top at the middle of its title is the panel of the rack.
  const title = rack.getByRole('heading', { name: 'Rack r01' });
  await expect
    .poll(() =>
      title.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      })
    )
    .toBe(true);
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
  await expect
    .poll(async () => (await boxes(page, drawer(page)))[0])
    .toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await act(page, 'Take Load and power off the page').click();
  await expect(act(page, 'Add Load and power')).toBeInViewport({ ratio: 1 });
  expect(await scrollWidths(page, 390)).toEqual([]);
  await act(page, 'Close drawer').click();
  await expect(load(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

for (const theme of ['deep-blue', 'light']) {
  for (const width of [1440, 390]) {
    test(`axe finds nothing with a widget off the page, then one added, at ${width} px in ${theme}`, async ({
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
      // The one just added is marked.
      await act(page, 'Add Power').click();
      await expect(act(page, 'Move Power up')).toBeFocused();
      expect(await axeViolations(page)).toEqual([]);
      if (width === 390) return;
      await act(page, 'Where to add What happened').click();
      await expect(page.getByRole('menu')).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    });
  }
}
