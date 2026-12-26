import { expect, test, type Locator, type Page } from '@playwright/test';

// Opens the node map style editor under Profile and returns its Preset radiogroup. A viewer or an
// operator can do this: the section reads no role.
export async function openOwnStyleEditor(page: Page): Promise<Locator> {
  await page.goto('/profile?tab=node-map');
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
      // 0.5 px of tolerance for sub-pixel layout rounding.
      for (const box of [outer, slot]) {
        expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
        expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
      }
    }
  });
}

test('in a 768 px column at 1440 px, the preview sits under the state list', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openOwnStyleEditor(page);
  const preview = page.getByRole('region', { name: 'Preview', exact: true });
  await expect(preview).toBeVisible();
  // The state list is the grid cell before the preview.
  const states = preview.locator('xpath=preceding-sibling::div[1]');
  const list = await states.boundingBox();
  const below = await preview.boundingBox();
  if (!list || !below) throw new Error('the editor has no box');
  // 0.5 px of tolerance for sub-pixel layout rounding.
  expect(below.y).toBeGreaterThanOrEqual(list.y + list.height - 0.5);
});

for (const width of [390, 1440]) {
  test(`from the keyboard at ${width} px, Reset all drops the edits and keeps the preset`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const presets = await openOwnStyleEditor(page);
    await presets.getByRole('radio', { name: 'Shapes only' }).click();
    const checked = presets.getByRole('radio', { name: 'Shapes only' });
    await expect(checked).toBeChecked();
    // One edit, then up to its Reset all, the tab stop after the checked preset.
    await page.getByRole('button', { name: /^Down\b/ }).click();
    await page
      .getByRole('radiogroup', { name: 'Shape' })
      .getByRole('radio', { name: 'Circle' })
      .click();
    await page.keyboard.press('Escape');
    const reset = presets.getByRole('button', { name: 'Reset all' });
    const count = presets.getByText('Edited: 1 state');
    await expect(count).toBeVisible();
    // The count is on one line, with the button under it where the card is too narrow for both.
    const text = await count.boundingBox();
    const button = await reset.boundingBox();
    if (!text || !button) throw new Error('the card has no count or no button');
    expect(text.height).toBeLessThan(25);
    if (width === 390) expect(button.y).toBeGreaterThanOrEqual(text.y + text.height - 0.5);
    else expect(button.x).toBeGreaterThanOrEqual(text.x + text.width);

    await checked.focus();
    await page.keyboard.press('Tab');
    await expect(reset).toBeFocused();

    // An arrow moves the choice from a radio only.
    await page.keyboard.press('ArrowDown');
    await expect(checked).toBeChecked();
    await expect(reset).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(reset).toHaveCount(0);
    await expect(checked).toBeChecked();
    await expect(checked).toBeFocused();
  });
}
