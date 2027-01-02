// The result of a power change on many nodes: what it draws at 10,000 hosts, and what stays in reach.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes, openAtSize, switchRole } from './helpers';

// A page of 10,000 hosts can take a slow runner more than the 5 s of an assertion to draw, and to
// answer while the actions are sent.
const slow = expect.configure({ timeout: 20_000 });

/**
 * On Hosts, as an admin, a power action on every node, with its reason and its count typed. The nodes
 * are chosen on a wide window, then it takes its size.
 */
async function powerAll(page: Page, action: string, size: { width: number; height: number }) {
  await switchRole(page, 'Admin');
  const all = page.getByRole('checkbox', { name: 'Select all rows' });
  // The label takes the click, not the hidden box.
  await all.locator('xpath=..').click();
  const bar = page.locator('[data-selection-bar]');
  await bar.getByRole('button', { name: 'Power', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${action}`) }).click();
  const dialog = page.getByRole('dialog', { name: new RegExp(`^${action}`) });
  await slow(dialog).toBeVisible();
  await page.setViewportSize(size);
  await dialog.getByRole('textbox', { name: /^Reason/ }).fill('cooling check');
  const label = await dialog.getByText(/^Type \d+ to confirm/).innerText();
  await dialog.getByRole('textbox', { name: /^Type/ }).fill(label.replace(/\D/g, ''));
  return dialog;
}

/** What is wider than its box in the dialog, from its sentences to its frame. */
const wide = (dialog: Locator) =>
  dialog.evaluate((el) =>
    [el, ...el.querySelectorAll('div, ul, p')]
      .filter((e) => !e.matches('.sr-only') && e.scrollWidth > e.clientWidth + 1)
      .map((e) => `${e.tagName} ${e.className}`)
  );

test.describe('at 10,000 hosts', () => {
  test.describe.configure({ timeout: 180_000 });

  for (const [width, height] of [
    [2560, 1440],
    [390, 844],
  ] as const) {
    test(`Left out wraps, and the result draws its nodes in groups, at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 2560, height: 1440 });
      await openAtSize(page, 'Large', '/hosts');
      const dialog = await powerAll(page, 'Power reset', { width, height });
      await expect(dialog.getByText(/^Left out: /)).toBeVisible();
      expect(await wide(dialog)).toEqual([]);

      await dialog.getByRole('button', { name: /^Power reset/ }).click();
      await slow(dialog.getByRole('group', { name: /^Running/ }).first()).toBeVisible();
      await expect(
        dialog.getByRole('group', { name: /^Not sent yet: batches \d+ to \d+, from/ })
      ).toBeVisible();
      // No row per node, so thousands of them cost no more than a few.
      expect(await dialog.locator('*').count()).toBeLessThan(400);
      expect(await wide(dialog)).toEqual([]);

      // What scrolls is under Stop the rest.
      const stop = dialog.getByRole('button', { name: 'Stop the rest' });
      await expect(stop).toBeInViewport({ ratio: 1 });
      await dialog.getByText(/^Reason given: /).scrollIntoViewIfNeeded();
      await expect(stop).toBeInViewport({ ratio: 1 });
      await stop.click();
      const left = dialog.getByRole('group', { name: 'Not sent: you stopped the rest.' });
      await slow(left).toBeVisible();
      await expect(left.getByRole('button', { name: /^Copy the \d/ })).toBeVisible();
      expect(await dialog.locator('*').count()).toBeLessThan(400);
      expect(await wide(dialog)).toEqual([]);
    });
  }
});

for (const [width, height] of [
  [2560, 1440],
  [390, 844],
] as const) {
  test(`Stop the rest is under the bar, over no alert, at ${width} px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.goto('/hosts');
    const dialog = await powerAll(page, 'Power off', { width, height });
    await dialog.getByRole('button', { name: /^Power off/ }).click();
    const stop = dialog.getByRole('button', { name: 'Stop the rest' });
    const [bar, button] = await boxes(
      page,
      dialog.getByRole('list', { name: 'Nodes by state' }),
      stop
    );
    expect(button.y).toBeGreaterThanOrEqual(bar.y + bar.height);

    // The nodes go down, and their alerts show. A click still reaches the button, as Playwright
    // checks that nothing covers it.
    await expect(page.getByText(/^NodeDown/).last()).toBeVisible({ timeout: 60_000 });
    await stop.click({ timeout: 5_000 });
    await expect(stop).toHaveCount(0);
    await expect(
      dialog.getByRole('group', { name: 'Not sent: you stopped the rest.' })
    ).toBeAttached();
  });
}

for (const [width, height] of [
  [2560, 1440],
  [390, 844],
] as const) {
  test(`after a long sleep, the two answers are side by side, away from Stop the rest, at ${width} px`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.clock.install();
    await page.goto('/hosts');
    const dialog = await powerAll(page, 'Power reset', { width, height });
    await dialog.getByRole('button', { name: /^Power reset/ }).click();
    await page.clock.runFor(5_000);
    // The tab sleeps for an hour.
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now + 60 * 60_000);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

    const send = dialog.getByRole('button', { name: 'Send them' });
    await expect(
      dialog.getByRole('group', { name: 'Not sent: this tab was asleep.' })
    ).toBeVisible();
    const [first, second] = await boxes(
      page,
      send,
      dialog.getByRole('button', { name: 'Leave them' })
    );
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);

    // A second press where Send them was does not stop what it has just sent.
    await send.click();
    const [stop] = await boxes(page, dialog.getByRole('button', { name: 'Stop the rest' }));
    const [x, y] = [first.x + first.width / 2, first.y + first.height / 2];
    const under =
      x >= stop.x && x <= stop.x + stop.width && y >= stop.y && y <= stop.y + stop.height;
    expect(under).toBe(false);
  });
}
