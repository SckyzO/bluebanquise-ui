import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes } from './helpers';

// Opens the node map style editor under Profile and returns its Preset radiogroup. A viewer or an
// operator can do this: the section reads no role.
async function openOwnStyleEditor(page: Page): Promise<Locator> {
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
      const [outer, slot, inner] = await boxes(page, card, area, preview);
      // 0.5 px of tolerance for sub-pixel layout rounding.
      for (const box of [outer, slot]) {
        expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
        expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
      }
    }
  });
}

for (const [width, beside] of [
  [2560, true],
  [1920, true],
  [1440, true],
  [1100, false],
] as const) {
  test(`at ${width} px, the preview is ${beside ? 'beside' : 'under'} the state list`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openOwnStyleEditor(page);
    const preview = page.getByRole('region', { name: 'Preview', exact: true });
    await expect(preview).toBeVisible();
    // The state list is the grid cell before the preview.
    const states = preview.locator('xpath=preceding-sibling::div[1]');
    const [list, sample] = await boxes(page, states, preview);
    // 0.5 px of tolerance for sub-pixel layout rounding.
    if (beside) expect(sample.x).toBeGreaterThanOrEqual(list.x + list.width - 0.5);
    else expect(sample.y).toBeGreaterThanOrEqual(list.y + list.height - 0.5);

    // From 1920 px up, the table of the sample shows its four columns without a scroll.
    if (width < 1920) return;
    const table = preview.getByRole('table', { name: 'Sample Hosts rows' });
    const hidden = await table.evaluate((el) => {
      const frame = el.parentElement!;
      return frame.scrollWidth - frame.clientWidth;
    });
    expect(hidden).toBeLessThanOrEqual(0);
  });
}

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
    // The card's border still grows here, and the page scrolls with it: one read for both.
    const [text, button] = await boxes(page, count, reset);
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
