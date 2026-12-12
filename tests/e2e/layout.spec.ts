import { expect, test, type Locator, type Page } from '@playwright/test';

// Layout checks, shared by the pages that fill or balance their columns. The reference width is
// 1 600 px; the two-column fills apply from `xl` (1 200 px) up.

// A panel is a scroll region (found by its name) or a card (found by the heading it holds: the
// Cosmos Card root is the nearest ancestor with the `rounded-2xl` outline).
function panel(page: Page, name: string): Locator {
  const region = page.getByRole('region', { name, exact: true });
  const card = page
    .getByRole('heading', { name, exact: true })
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")][1]');
  return region.or(card);
}

/** The bottom edge, in px, of each panel: a region by name, or the card holding the heading. */
export async function bottoms(page: Page, names: string[]): Promise<number[]> {
  return Promise.all(
    names.map(async (name) => {
      const box = await panel(page, name).boundingBox();
      if (!box) throw new Error(`No box for "${name}"`);
      return box.y + box.height;
    })
  );
}

async function setViewer(page: Page) {
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Viewer:/ }).click();
}

test.describe('overview at 1 600 px', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('overview columns end together, operator and viewer', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
    const [power, activity] = await bottoms(page, ['Cluster power', 'Activity']);
    expect(Math.abs(power - activity)).toBeLessThanOrEqual(1);

    await setViewer(page);
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toHaveCount(0);
    const [powerViewer, alerts] = await bottoms(page, ['Cluster power', 'Firing alerts']);
    expect(Math.abs(powerViewer - alerts)).toBeLessThanOrEqual(1);
  });

  test('small map groups share one line', async ({ page }) => {
    await page.goto('/');
    const names = ['fn_management', 'fn_login', 'fn_storage', 'fn_service'];
    const tops: number[] = [];
    for (const id of names) {
      const section = page.getByRole('region', { name: new RegExp(`^${id},`) });
      await expect(section).toBeVisible();
      const box = await section.boundingBox();
      tops.push(box?.y ?? Number.NaN);
    }
    expect(new Set(tops.map(Math.round)).size).toBe(1);
  });
});

test('below xl the overview flows', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
  // Whatever the column count, no two panels may overlap.
  const names = ['Cluster power', 'Firing alerts', 'Activity'];
  const boxes = await Promise.all(names.map((n) => panel(page, n).boundingBox()));
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart =
        !a || !b || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1 ||
        a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1;
      expect(apart).toBe(true);
    }
  }
});
