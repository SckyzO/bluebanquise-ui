import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeViolations } from './axe';

// The size of a laptop: a dialog on many nodes is taller than it. No motion: axe
// would read the contrast of a toast that starts to fade during its scan.
test.use({
  viewport: { width: 1366, height: 768 },
  contextOptions: { reducedMotion: 'reduce' },
});

/** The body of a dialog alone scrolls: with more to show, the panel would take the title and the buttons away. */
async function expectStill(title: Locator) {
  const panel = title.locator('xpath=ancestor::*[contains(@class, "overflow-y-auto")][1]');
  await expect(panel).toHaveCount(1);
  expect(await panel.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
}

/**
 * The title, and the button that ends the dialog, are on the screen while the body scrolls, and axe
 * finds nothing wrong in it.
 */
async function expectFramed(page: Page, title: Locator, button: Locator) {
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(button).toBeInViewport({ ratio: 1 });
  await expectStill(title);
  // What holds the list is the tab stop that scrolls, whatever it holds.
  const scrolls = page
    .getByRole('dialog')
    .locator('[tabindex="0"]')
    .filter({ has: page.locator('ul') });
  await expect(scrolls).toHaveCount(1);
  await expect.poll(() => scrolls.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  // axe grows the screen to the page: this one fits, so the dialog is still on a short screen.
  expect(page.viewportSize()!.height).toBe(768);
}

test('an action on many nodes keeps its title and its buttons on a short screen, to ask and to answer', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // A page with nothing below its fold.
  await page.goto('/no-such-page');
  await expect(page.getByText('Page not found', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('c[001-096]');
  await page.getByRole('option', { name: 'Drain…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Drain/ });
  const title = dialog.getByRole('heading', { level: 2 });

  await dialog.getByRole('button', { name: /^Show the \d+$/ }).click();
  const confirm = dialog.getByRole('button', { name: /^Drain \d+ nodes$/ });
  await expectFramed(page, title, confirm);

  await dialog.getByLabel(/^Reason/).fill('BIOS');
  const count = dialog.getByRole('textbox', { name: /^Type \d+ to confirm$/ });
  await count.fill((await count.getAttribute('placeholder'))!);
  await confirm.click();
  // Slurm takes 16 nodes every 1.3 s.
  await expect(title).toHaveText(/: \d+ of \d+ done$/, { timeout: 30_000 });
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({
    ratio: 1,
  });
  expect(await axeViolations(page)).toEqual([]);
});

test('a plan longer than a week keeps its title and its buttons on a phone held sideways', async ({
  page,
}) => {
  await page.goto('/operations?tab=planned');
  await page.getByRole('button', { name: 'Plan a maintenance…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
  await page.setViewportSize({ width: 844, height: 390 });
  await dialog.getByRole('button', { name: /^End/ }).click();
  await page.getByRole('button', { name: /next month/i }).click();
  await page.getByRole('button', { name: / 20th, / }).click();
  // Under the End date, and for screen readers alone under the times.
  await expect(dialog.getByText('A plan lasts 7 days at most.')).toHaveCount(2);

  const title = dialog.getByRole('heading', { level: 2 });
  await expectStill(title);
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Plan maintenance' })).toBeInViewport({
    ratio: 1,
  });
});
