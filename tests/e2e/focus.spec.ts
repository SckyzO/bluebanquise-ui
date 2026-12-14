import { expect, test } from '@playwright/test';

// What the unit tests cannot say: where the focus goes in a real browser, whose dialog trap and
// blur events differ from jsdom's.

test('the palette gives the focus back to what had it, on Escape', async ({ page }) => {
  await page.goto('/alerts');
  const save = page.getByRole('button', { name: 'Save filter' });
  await save.focus();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox')).toBeHidden();
  await expect(save).toBeFocused();
});

test('a reason dialog opens on its field and gives the focus back to its button', async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  const note = page.getByRole('button', { name: 'Add note' });
  await note.click();
  await expect(page.getByRole('dialog').getByLabel(/^Note/)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(note).toBeFocused();
});

test('the skip link is the first tab stop and moves the focus to the content', async ({ page }) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('the focus stays in the list when silencing takes the focused row out of it', async ({
  page,
}) => {
  await page.goto('/alerts?state=firing');
  await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();
  await page.keyboard.press('j');
  const row = page.locator('[data-alert-fp]').first();
  await expect(row).toBeFocused();
  const fp = await row.getAttribute('data-alert-fp');
  await page.keyboard.press('s');
  // The silenced alert is no longer firing: its row leaves the list, and the focus goes to the
  // group header or to a row, not to <body> (Chromium blurs a removed element: the list must
  // still know where to put the focus back).
  await expect(page.locator(`[data-alert-fp="${fp}"]`)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement?.hasAttribute('data-alert-fp') === true ||
          document.activeElement?.hasAttribute('data-group') === true
      )
    )
    .toBe(true);
});
