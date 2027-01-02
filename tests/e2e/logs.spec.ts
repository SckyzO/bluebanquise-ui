import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes } from './helpers';

// What the unit tests cannot say of the log lines: what a real browser does of a key once the focus
// has moved, and the heights.

/** The lines of a log, by their level: each has a button of its own for its fields, left out here. */
const linesOf = (log: Locator) => log.getByRole('button', { name: /INFO|WARN|ERROR/ });

/** Waits for the page to be drawn that many times. */
const frames = (page: Page, count: number) =>
  page.evaluate(async (left) => {
    for (; left > 0; left--) await new Promise(requestAnimationFrame);
  }, count);

/** How far the lines are from their end, in px. */
const toEnd = (log: Locator) =>
  log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

test('Enter on a line of the Logs page opens it, and it stays open', async ({ page }) => {
  await page.goto('/logs');
  const lines = linesOf(page.getByRole('log', { name: 'Host logs' }));
  // Paused, the lines stay where they are.
  await page.getByRole('button', { name: 'Pause' }).click();
  await lines.first().focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Log line' });
  await expect(drawer.getByRole('heading', { name: 'Log line' })).toBeFocused();
  // The same key must not press what it has just opened.
  await page.keyboard.press('Shift');
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

for (const [width, height] of [
  [1920, 1080],
  [2560, 1440],
] as const) {
  test(`the lines end the page with the screen at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/logs');
    const log = page.getByRole('log', { name: 'Host logs' });
    await expect(linesOf(log).first()).toBeVisible();
    const past = () => page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
    await expect.poll(past).toBe(0);
    const [panel, main] = await boxes(
      page,
      page.getByRole('region', { name: 'Host logs' }),
      page.locator('main')
    );
    // The page has 32 px under its last panel.
    const under = main!.y + main!.height - panel!.y - panel!.height;
    expect(under).toBeGreaterThanOrEqual(32);
    expect(under).toBeLessThan(35);
  });
}

test('on a low screen the panel is as tall as the screen, seen whole after a scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/logs');
  const panel = page.getByRole('region', { name: 'Host logs' });
  const main = page.locator('main');
  await expect(linesOf(panel.getByRole('log')).first()).toBeVisible();
  // The screen shows 24 px of the page over the panel, and 24 under it.
  await expect
    .poll(async () => {
      const [p, m] = await boxes(page, panel, main);
      return Math.abs(m!.height - p!.height - 48);
    })
    .toBeLessThanOrEqual(1);
  await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(panel).toBeInViewport({ ratio: 1 });
});

test('a banner that comes takes its room from the lines', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/logs?director=1');
  const log = page.getByRole('log', { name: 'Host logs' });
  await expect(linesOf(log).first()).toBeVisible();
  const [before] = await boxes(page, log);
  await page
    .getByRole('region', { name: 'Director' })
    .getByRole('button', { name: 'Stop Prometheus' })
    .click();
  await expect(page.getByText('Prometheus has not answered')).toBeVisible();
  await expect.poll(async () => (await boxes(page, log))[0]!.height).toBeLessThan(before!.height);
  // The newest line has not gone under the edge.
  expect(await toEnd(log)).toBeLessThanOrEqual(1);
  const past = () => page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
  await expect.poll(past).toBe(0);
});

test('a paused log stays paused, and at its newest line, when the screen changes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/logs');
  const log = page.getByRole('log', { name: 'Host logs' });
  await expect(linesOf(log).first()).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  const [before] = await boxes(page, log);
  await page.setViewportSize({ width: 1920, height: 1300 });
  await expect
    .poll(async () => (await boxes(page, log))[0]!.height)
    .toBeGreaterThan(before!.height + 200);
  // The browser says a frame later that it has moved the lines.
  await frames(page, 2);
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  // Nor does it jump away from the lines being read, in a lower one either.
  expect(await toEnd(log)).toBeLessThan(60);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(async () => (await boxes(page, log))[0]!.height).toBe(before!.height);
  expect(await toEnd(log)).toBeLessThan(60);
});

for (const url of ['/logs', '/hosts/c001/logs']) {
  test(`a text looked for does not stop the lines on ${url}`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(url);
    const log = page.getByRole('log');
    await expect(linesOf(log).first()).toBeVisible();
    await page.getByRole('textbox', { name: 'Line contains' }).fill('e');
    await expect(log.locator('mark').first()).toBeVisible();
    expect(await toEnd(log)).toBeLessThanOrEqual(1);
    await frames(page, 2);
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  });
}

test('a phone turned on its side keeps a paused log near its newest line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/logs');
  const log = page.getByRole('log', { name: 'Host logs' });
  await expect(linesOf(log)).toHaveCount(50);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(() => toEnd(log)).toBeGreaterThan(0);
  expect(await toEnd(log)).toBeLessThan(60);
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
});

test('the lines end the page with the screen when the window scrolls it, at 800 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 1100 });
  await page.goto('/logs');
  const panel = page.getByRole('region', { name: 'Host logs' });
  await expect(linesOf(panel.getByRole('log')).first()).toBeVisible();
  const main = page.locator('main');
  const past = () =>
    main.evaluate((el) => el.parentElement!.scrollHeight - el.parentElement!.clientHeight);
  await expect.poll(past).toBe(0);
  // And the lines have taken the room there is.
  const [p, m] = await boxes(page, panel, main);
  expect(m!.y + m!.height - p!.y - p!.height).toBeLessThan(35);
  // They give it back at once on a lower screen. Measured on `main`, as tall as the page, they
  // would get there too, but one px a frame.
  await page.setViewportSize({ width: 800, height: 900 });
  await frames(page, 10);
  expect(await past()).toBe(0);
});

test('on a phone the lines are in the page, the newest first', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/logs');
  const log = page.getByRole('log', { name: 'Host logs' });
  await expect(linesOf(log)).toHaveCount(50);
  const room = await log.evaluate((el) => ({
    down: el.scrollHeight - el.clientHeight,
    across: el.scrollWidth - el.clientWidth,
  }));
  expect(room).toEqual({ down: 0, across: 0 });
  const times = await log.locator('time').evaluateAll((all) =>
    // The hidden row that Cosmos measures has the time 0.
    all.map((el) => Date.parse((el as HTMLTimeElement).dateTime)).filter((t) => t > 0)
  );
  expect(times).toHaveLength(50);
  expect(times).toEqual([...times].sort((a, b) => b - a));
});

test('on a phone the lines hold still while one reads them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/logs');
  const log = page.getByRole('log');
  const status = page.getByRole('status', { name: 'Lines shown' });
  await expect(linesOf(log).nth(30)).toBeVisible();
  await expect(status).toContainText('Following');
  // Under 1024 px, what scrolls is around `main`. The pause moves no line either: the page makes up
  // for what then comes over them.
  const read = linesOf(log).nth(12);
  const [text, at] = await read.evaluate((line) => {
    const screen = line.closest('main')!.parentElement!;
    const log = line.closest('[role="log"]')!;
    const past = log.getBoundingClientRect().top - screen.getBoundingClientRect().top + 300;
    screen.scrollTop += past;
    return [line.textContent, line.getBoundingClientRect().y] as const;
  });
  await expect(status).toContainText('Stopped');
  await expect(status).toContainText(/Stopped, [1-9]\d* new lines? since/);
  expect(await read.textContent()).toBe(text);
  expect((await read.boundingBox())!.y).toBeCloseTo(at, 0);
  await log.evaluate((el) => el.closest('main')!.parentElement!.scrollTo(0, 0));
  await expect(status).toContainText('Following');
});

test('the console is right under its search on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/hosts/c017/console');
  const [search, log] = await boxes(
    page,
    page.getByLabel('Find in the console'),
    page.getByRole('log')
  );
  expect(log!.y - search!.y - search!.height).toBeLessThan(20);
});

test('the lines of every host are counted up to a range of 1 h', async ({ page }) => {
  await page.goto('/logs?range=1h');
  const level = page.getByRole('group', { name: 'Level' });
  await expect(level.getByRole('button', { name: /^info\s*, \d+ lines$/ })).toBeVisible();
  await page.goto('/logs?range=6h');
  await expect(level.getByRole('button', { name: 'info', exact: true })).toBeVisible();
});

for (const [section, name] of [
  ['logs', 'Logs'],
  ['console', 'Console'],
] as const) {
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
    [2560, 1440],
  ] as const) {
    test(`the ${name} tab of a host is seen whole at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/hosts/c017/${section}`);
      const panel = page.getByRole('region', { name, exact: true });
      const main = page.locator('main');
      await expect(panel.getByRole('log')).toBeVisible();
      // As tall as the screen at most, and at the end of the page: one scroll shows it all.
      await expect
        .poll(async () => {
          const [p, m] = await boxes(page, panel, main);
          return p!.height <= m!.height;
        })
        .toBe(true);
      await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await expect(panel).toBeInViewport({ ratio: 0.99 });
      const [log] = await boxes(page, panel.getByRole('log'));
      expect(log!.height).toBeGreaterThanOrEqual(300);
    });
  }
}

test('the search of the console goes to its line, on a phone too', async ({ page }) => {
  for (const { at, size } of [
    { at: /^Line 1 of \d+$/, size: { width: 1920, height: 1080 } },
    // The page stays where the text is typed, on no line yet.
    { at: /^\d+ lines$/, size: { width: 390, height: 844 } },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/hosts/c017/console');
    const panel = page.getByRole('region', { name: 'Console', exact: true });
    await expect(panel.getByText('log opened at')).toBeVisible();
    await panel.getByRole('textbox', { name: 'Find in the console' }).fill('c017');
    const where = panel.getByRole('status', { name: 'Lines found' });
    await expect(where).toHaveText(at);
    await panel.getByRole('button', { name: 'Previous' }).click();
    const count = (await where.textContent())!.match(/^Line (\d+) of \1$/);
    expect(count, 'the last line found').not.toBeNull();
    await expect(panel.getByRole('log').locator('mark').last()).toBeInViewport();
  }
});

test('on a phone the search of the console stays over the lines', async ({ page }) => {
  // So low that the few lines of the demo are taller than the screen.
  await page.setViewportSize({ width: 390, height: 300 });
  await page.goto('/hosts/c017/console');
  const panel = page.getByRole('region', { name: 'Console', exact: true });
  await panel.getByRole('textbox', { name: 'Find in the console' }).fill('c017');
  await panel.getByRole('log').evaluate((el) => el.scrollIntoView({ block: 'end' }));
  const next = panel.getByRole('button', { name: 'Next' });
  await expect(next).toBeInViewport({ ratio: 1 });
  await next.click();
  await expect(panel.getByRole('status', { name: 'Lines found' })).toHaveText(/^Line 1 of/);
  await expect(next).toBeInViewport({ ratio: 1 });
});

test('the link of the Logs card opens the tab on the lines of the card', async ({ page }) => {
  await page.goto('/hosts/c017');
  const card = page.getByRole('region', { name: 'Logs', exact: true });
  const info = card.getByRole('button', { name: 'info' });
  await info.click();
  await expect(info).toHaveAttribute('aria-pressed', 'false');
  await card.getByRole('link', { name: 'Logs' }).click();
  await expect(page).toHaveURL(/\/hosts\/c017\/logs\?level=error%2Cwarning&range=24h$/);
  const level = (name: string) =>
    page.getByRole('group', { name: 'Level' }).getByRole('button', { name });
  await expect(level('info')).toHaveAttribute('aria-pressed', 'false');
  await expect(level('error')).toHaveAttribute('aria-pressed', 'true');
  // The address keeps them, and the card starts again with every level.
  await page.reload();
  await expect(level('info')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('link', { name: 'Overview' }).last().click();
  await expect(level('info')).toHaveAttribute('aria-pressed', 'true');
});

test('on a phone the Logs card has room for its levels and five lines', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/hosts/c017');
  const card = page.getByRole('region', { name: 'Logs', exact: true });
  await expect(card.getByRole('log')).toBeVisible();
  const [whole, levels] = await boxes(page, card, card.getByRole('group', { name: 'Level' }));
  expect(whole!.height).toBeGreaterThanOrEqual(260);
  const under = whole!.y + whole!.height - levels!.y - levels!.height;
  expect(under, 'px left to the lines').toBeGreaterThanOrEqual(120);
});
