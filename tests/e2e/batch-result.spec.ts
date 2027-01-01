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
    test(`Left out wraps, and the result draws the rows in view as it scrolls, at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 2560, height: 1440 });
      await openAtSize(page, 'Large', '/hosts');
      const dialog = await powerAll(page, 'Power reset', { width, height });
      await expect(dialog.getByText(/^Left out: /)).toBeVisible();
      expect(await wide(dialog)).toEqual([]);

      await dialog.getByRole('button', { name: /^Power reset/ }).click();
      const first = dialog.getByRole('list', { name: /^Nodes 1 to 50 of \d{4}$/ });
      await slow(first).toBeVisible();
      const rows = dialog.getByRole('listitem');
      await slow.poll(() => rows.count()).toBeLessThanOrEqual(250);

      // End goes to the last row, which is drawn; the first ones are not any more.
      await dialog.getByRole('region').focus();
      await page.keyboard.press('End');
      const last = dialog.getByRole('list', { name: /^Nodes \d+ to (\d+) of \1$/ });
      await slow(last.getByRole('listitem').last()).toBeInViewport();
      await slow(first).toHaveCount(0);
      expect(await rows.count()).toBeLessThanOrEqual(250);
      expect(await wide(dialog)).toEqual([]);
      await slow(dialog.getByRole('button', { name: 'Stop the rest' })).toBeInViewport({
        ratio: 1,
      });

      // One row in five takes two more lines in one block out of three, as the ones of a pack that
      // says why it failed: the blocks have other heights than the first.
      await page.addStyleTag({
        content: '[data-block]:nth-child(3n) li:nth-child(5n) { padding-bottom: 3rem }',
      });
      const past = await jumps(dialog, 16);
      expect(past.filter((px) => Math.abs(px) > 1)).toEqual([]);
    });
  }
});

/**
 * Scrolls the dialog up as Page Up does, `times` times, and gives how many px the first row in view
 * went too far each time: 0, unless the rows jumped as a block above them was drawn. It waits for the
 * blocks and not for a number of frames: on a slow page, the first row found was still one of the end
 * of the list, which then left the page.
 */
const jumps = (dialog: Locator, times: number) =>
  dialog.getByRole('region').evaluate(async (box, times) => {
    const by = Math.round(box.clientHeight * 0.875);
    const frame = () => new Promise(requestAnimationFrame);
    const top = () => box.getBoundingClientRect().top;
    // The blocks in view, and those less than the height of the box away, have their rows.
    const isDrawn = () =>
      [...box.querySelectorAll('[data-block]')].every((block) => {
        const { top: from, bottom: to } = block.getBoundingClientRect();
        const isNear = to > top() - box.clientHeight + 1 && from < top() + 2 * box.clientHeight - 1;
        return !isNear || block.querySelector('li') !== null;
      });
    const drawn = async () => {
      const limit = performance.now() + 20_000;
      do {
        await frame();
        if (performance.now() > limit)
          throw new Error('The rows in view are not drawn after 20 s.');
      } while (!isDrawn());
      // The browser then puts the rows back in their place.
      await frame();
    };
    const past: number[] = [];
    box.scrollTop = box.scrollHeight / 2;
    await drawn();
    for (let i = 0; i < times; i++) {
      const row = [...box.querySelectorAll('li')].find(
        (li) => li.getBoundingClientRect().top >= top()
      )!;
      const before = row.getBoundingClientRect().top;
      box.scrollTop -= by;
      await drawn();
      if (!row.isConnected) throw new Error('The row to follow has left the page.');
      past.push(Math.round(row.getBoundingClientRect().top - before - by));
    }
    return past;
  }, times);

for (const [width, height] of [
  [2560, 1440],
  [390, 844],
] as const) {
  test(`Stop the rest is beside the progress bar, over no alert, at ${width} px`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.goto('/hosts');
    const dialog = await powerAll(page, 'Power off', { width, height });
    await dialog.getByRole('button', { name: /^Power off/ }).click();
    const stop = dialog.getByRole('button', { name: 'Stop the rest' });
    const [bar, button] = await boxes(page, dialog.getByRole('progressbar'), stop);
    expect(button.x).toBeGreaterThanOrEqual(bar.x + bar.width);
    expect(bar.y).toBeGreaterThanOrEqual(button.y);
    expect(bar.y + bar.height).toBeLessThanOrEqual(button.y + button.height);

    // The nodes go down, and their alerts show. A click still reaches the button, as Playwright
    // checks that nothing covers it.
    await expect(page.getByText(/^NodeDown/).last()).toBeVisible({ timeout: 60_000 });
    await stop.click({ timeout: 5_000 });
    await expect(stop).toHaveCount(0);
    await expect(dialog.getByText('Not sent: stopped.').first()).toBeAttached();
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
    await expect(dialog.getByText(/ nodes were not sent: this tab was asleep\.$/)).toBeVisible();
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
