import { expect, test, type Page } from '@playwright/test';

// The new host page at /hosts/:name. What the unit tests cannot say: a reload, real widths, and
// where the focus lands in a real browser.

const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });

test('a note on c017 shows with jdoe, and is gone after a reload', async ({ page }) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  const notes = page.getByRole('region', { name: 'Notes', exact: true });
  await notes.getByLabel('Add a note for the team').fill('swapped the fan, watching it');
  await notes.getByRole('button', { name: 'Add', exact: true }).click();
  const note = notes.getByRole('listitem').filter({ hasText: 'swapped the fan, watching it' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('jdoe');

  // The store lives in the tab: a reload is a fresh simulated store.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(page.getByText('swapped the fan, watching it')).toHaveCount(0);
});

test('?tab=probes survives a reload; All 9 moves the focus to the Probes tab', async ({ page }) => {
  await page.goto('/hosts/c017?tab=probes');
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-selected', 'true');

  await page.goto('/hosts/c017');
  await expect(tab(page, 'Overview')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('link', { name: 'All 9' }).click();
  await expect(page).toHaveURL(/tab=probes/);
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'Probes')).toBeFocused();
});

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('every tab has no horizontal scroll, and the three header buttons are visible', async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
    const tabs = ['Overview', 'Probes', 'Metrics', 'Jobs', 'Events', 'Logs', 'Console', 'Inventory'];
    for (const name of tabs) {
      await tab(page, name).click();
      await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
      // The page itself never scrolls sideways: the tab strip scrolls inside its own box.
      const wide = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('html');
        for (let el = document.querySelector('main'); el; el = el.parentElement) {
          if (el.scrollWidth > window.innerWidth) out.push(el.tagName.toLowerCase());
        }
        return out;
      });
      expect(wide, `${name}: elements wider than the screen`).toEqual([]);
      // The header is above the tabs: a click on a tab may have scrolled it out of sight.
      await page.getByRole('heading', { name: 'c017', level: 1 }).evaluate((h) => h.scrollIntoView());
      for (const button of ['Probe now', 'Power', 'Actions']) {
        // The header's, first on the page: on the Overview, the Back to production card has its
        // own Probe now.
        await expect(
          page.getByRole('button', { name: new RegExp(`^${button}`) }).first(),
          `${name}: ${button}`
        ).toBeInViewport({ ratio: 1 });
      }
    }
  });
});

for (const width of [1280, 1440]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 } });

    test(`two columns, no card over another, nothing clipped, right cards at least 18rem`, async ({
      page,
    }) => {
      await page.goto('/hosts/c017');
      const overview = page.getByRole('tabpanel');
      const cards = overview.locator(
        'xpath=.//*[contains(concat(" ", @class, " "), " rounded-2xl ")][not(ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")])]'
      );
      await expect(cards.first()).toBeVisible();
      const n = await cards.count();
      expect(n).toBeGreaterThan(6);
      const boxes = [];
      for (let i = 0; i < n; i++) {
        const b = await cards.nth(i).boundingBox();
        expect(b, `card ${i}`).not.toBeNull();
        boxes.push(b!);
      }
      // Two columns: the cards start at two distinct left edges.
      const lefts = [...new Set(boxes.map((b) => Math.round(b.x)))];
      expect(lefts.length, `left edges ${lefts.join(', ')}`).toBeGreaterThanOrEqual(2);
      // No card over another.
      for (const [i, a] of boxes.entries()) {
        for (const [j, b] of boxes.slice(i + 1).entries()) {
          const apart =
            a.y + a.height <= b.y + 1 ||
            b.y + b.height <= a.y + 1 ||
            a.x + a.width <= b.x + 1 ||
            b.x + b.width <= a.x + 1;
          expect(apart, `card ${i} and card ${i + 1 + j} must not overlap`).toBe(true);
        }
      }
      // The right column's cards: the ones at the rightmost left edge, 18rem (288 px) at least.
      const rightEdge = Math.max(...lefts);
      const right = boxes.filter((b) => Math.round(b.x) === rightEdge);
      expect(right.length).toBeGreaterThan(1);
      for (const b of right) expect(b.width).toBeGreaterThanOrEqual(288);
      // Nothing clipped: no card reaches past the screen, and none holds a child wider than itself.
      for (const b of boxes) expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
      const clipped = await cards.evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.querySelector('h2,h3')?.textContent ?? '?')
      );
      expect(clipped).toEqual([]);
    });
  });
}

test("the band's Acknowledge error on c017 moves the focus to the next row's action; on a host with one row, to the h1", async ({
  page,
}) => {
  // Resume waits for Slurm to show the node back, which takes up to one refresh (30 s).
  test.setTimeout(60_000);
  const band = page.getByRole('region', { name: 'Needs attention' });

  // c017: the error, the drain and an alert. The row after the error is the drain's Resume.
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await band.getByRole('button', { name: 'Acknowledge error…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Reason/).fill('fixed');
  await dialog.getByRole('button', { name: 'Acknowledge error', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(band.getByRole('button', { name: 'Acknowledge error…' })).toHaveCount(0);
  await expect(band.getByRole('button', { name: 'Resume' })).toBeFocused();

  // c098 has one row, the drain: once it is gone there is no action left, and the focus goes to the h1.
  await page.goto('/hosts/c098');
  await expect(band.getByRole('listitem')).toHaveCount(1);
  await band.getByRole('button', { name: 'Resume' }).click();
  await expect(band).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'c098', level: 1 })).toBeFocused();
});
