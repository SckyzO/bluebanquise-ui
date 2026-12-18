import { expect, test } from '@playwright/test';

// The Customize panel offers four fonts beyond the default one. Each needs its FontFace
// declared and loaded, or the page quietly falls back to system-ui.

test.describe('fonts', () => {
  for (const [id, family] of [
    ['inter', 'Inter Variable'],
    ['plex', 'IBM Plex Sans Variable'],
    ['montserrat', 'Montserrat Variable'],
    ['open-sans', 'Open Sans Variable'],
  ]) {
    test(`${id} loads ${family}`, async ({ page }) => {
      await page.addInitScript((font) => {
        localStorage.setItem('bbui.appearance', JSON.stringify({ font }));
      }, id);
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      const loaded = await page.evaluate(async (f) => {
        await document.fonts.ready;
        return [...document.fonts].some(
          (x) => x.family.replace(/"/g, '') === f && x.status === 'loaded'
        );
      }, family);
      expect(loaded).toBe(true);
    });
  }
});
