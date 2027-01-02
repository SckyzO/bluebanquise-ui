// Where the Overview and Operations say what is new since the visit, as chosen in Profile.
import { expect, test, type Page } from '@playwright/test';
import { boxes, newsCounter, openNews, scrollWidths } from './helpers';

const PLACES = ['Counter', 'Banner', 'Bell'] as const;
type Place = (typeof PLACES)[number];

const card = (page: Page, place: Place) => page.getByRole('radio', { name: place, exact: true });
const banner = (page: Page) => page.getByRole('region', { name: 'What is new' });
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const inBell = (page: Page) => page.getByRole('region', { name: 'Since your visit', exact: true });
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const listRows = (page: Page) =>
  page.getByRole('table', { name: 'What needs someone' }).locator('tbody tr');

/** The choice of a person who came before. */
const keep = (page: Page, place: Place) =>
  page.addInitScript((news) => {
    if (localStorage.getItem('bbui.preferences') !== null) return;
    localStorage.setItem('bbui.preferences', JSON.stringify({ version: 1, news }));
  }, place.toLowerCase());

/** The news is in this place, and in no other. */
async function onlyIn(page: Page, place: Place) {
  await expect(newsCounter(page)).toHaveCount(place === 'Counter' ? 1 : 0);
  await expect(banner(page)).toHaveCount(place === 'Banner' ? 1 : 0);
  await expect(bell(page)).toHaveText(place === 'Bell' ? '10' : '');
}

for (const place of PLACES) {
  test(`${place}: one place on both pages, after a reload too, until the reset`, async ({
    page,
  }) => {
    await page.goto('/profile?tab=preferences');
    await expect(card(page, 'Counter')).toBeChecked();
    // Anywhere on the card: here, its drawing.
    await page
      .locator('label', { has: card(page, place) })
      .locator('svg')
      .click();
    await expect(card(page, place)).toBeChecked();
    for (const url of ['/', '/operations']) {
      await page.goto(url);
      await expect(title(page, url === '/' ? 'Cluster overview' : 'Operations')).toBeVisible();
      await onlyIn(page, place);
    }
    await page.goto('/profile?tab=browser-data');
    await page.getByRole('button', { name: 'Reset my preferences' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click();
    await page.goto('/');
    await onlyIn(page, 'Counter');
  });
}

test('the arrows of the keyboard choose the card', async ({ page }) => {
  await page.goto('/profile?tab=preferences');
  await card(page, 'Counter').focus();
  for (const place of ['Banner', 'Bell', 'Counter'] as const) {
    await page.keyboard.press('ArrowRight');
    await expect(card(page, place)).toBeFocused();
    await expect(card(page, place)).toBeChecked();
  }
});

test('on a phone, the cards are one under the other, and the panel of the bell in the window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profile?tab=preferences');
  const cards = await boxes(
    page,
    ...PLACES.map((place) => page.locator('label', { has: card(page, place) }))
  );
  for (const [i, { x, y }] of cards.entries()) {
    expect(x).toBe(cards[0]!.x);
    if (i > 0) expect(y).toBeGreaterThan(cards[i - 1]!.y + cards[i - 1]!.height);
  }
  expect(await scrollWidths(page, 390)).toEqual([]);
  await card(page, 'Bell').check();
  await bell(page).click();
  await expect(inBell(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('No notification')).toBeInViewport({ ratio: 1 });
  // A finger cannot point at a name to read its end.
  const cut = await inBell(page)
    .getByRole('list', { name: 'The newest' })
    .locator('span')
    .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length);
  expect(cut).toBe(0);
  expect(await scrollWidths(page, 390)).toEqual([]);
});

test('the banner leads to what is new, and its button empties both pages', async ({ page }) => {
  await keep(page, 'Banner');
  await page.goto('/');
  await expect(banner(page)).toContainText(
    /: login3 NodeHighLoad, c145 .+, io07 .+ and 4 more issues; 2 back in production; 1 note\.Mark as seen$/
  );
  await banner(page).getByRole('link', { name: '4 more issues' }).click();
  await expect(page).toHaveURL(/\/operations\?since=visit$/);
  await expect(title(page, 'Operations')).toBeVisible();
  await banner(page).getByRole('button', { name: 'Mark as seen' }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(title(page, 'Operations')).toBeFocused();
  await page.goBack();
  await expect(title(page, 'Cluster overview')).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test('the list of the Overview takes back the room of the banner that closes', async ({ page }) => {
  // The time of the visit takes more room in the banner when it was the day before: in the evening it
  // would be on one line.
  await page.clock.setFixedTime(new Date('2026-12-11T09:00:00Z'));
  await keep(page, 'Banner');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  // The banner has two lines there.
  await expect(listRows(page)).toHaveCount(5);
  await expect(page.getByRole('link', { name: '5 more in Operations' })).toBeInViewport({
    ratio: 1,
  });
  await banner(page).getByRole('button', { name: 'Mark as seen' }).click();
  await expect(listRows(page)).toHaveCount(7);
});

test('the bell has the news on a page that has none, and keeps its panel once it is seen', async ({
  page,
}) => {
  await keep(page, 'Bell');
  await page.goto('/hosts');
  await expect(bell(page)).toHaveText('10');
  await bell(page).click();
  await inBell(page).getByRole('link', { name: 'login3' }).click();
  await expect(page).toHaveURL(/\/operations\?issue=login3$/);
  await expect(inBell(page)).toHaveCount(0);
  const issue = page.getByRole('dialog').filter({ hasText: 'login3' });
  await expect(issue).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(issue).toHaveCount(0);

  await bell(page).click();
  await inBell(page).getByRole('button', { name: 'Mark as seen' }).click();
  await expect(inBell(page)).toHaveCount(0);
  await expect(page.getByText('No notification')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeFocused();
  await expect(bell(page)).toHaveText('');
});

test('a choice made in another tab moves the news at once', async ({ page, context }) => {
  await page.goto('/');
  await openNews(page);
  const other = await context.newPage();
  await other.goto('/profile?tab=preferences');
  await card(other, 'Banner').check();
  await onlyIn(page, 'Banner');
});
