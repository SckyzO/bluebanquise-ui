import { expect, test, type Locator, type Page } from '@playwright/test';

// Opens the node map style editor under Settings and returns its section. A viewer or an
// operator can do this: the section reads no role.
export async function openOwnStyleEditor(page: Page): Promise<Locator> {
  await page.goto('/settings');
  await page.getByText('My own style', { exact: true }).click();
  const presets = page.getByRole('radiogroup', { name: 'Preset' });
  await expect(presets).toBeVisible();
  return presets;
}

for (const width of [390, 1440]) {
  test(`each preset preview stays inside its card at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const presets = await openOwnStyleEditor(page);
    const cards = presets.getByRole('radio');
    const count = await cards.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      const card = cards.nth(i);
      // The preview box is the span the card draws inside its 40 px area: it holds the state marks.
      const area = card.locator(':scope > div').first();
      const preview = area.locator(':scope > span').first();
      await preview.scrollIntoViewIfNeeded();
      const outer = await card.boundingBox();
      const slot = await area.boundingBox();
      const inner = await preview.boundingBox();
      if (!outer || !slot || !inner) throw new Error('a preset card has no box');
      for (const box of [outer, slot]) {
        expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
        expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
      }
    }
  });
}
