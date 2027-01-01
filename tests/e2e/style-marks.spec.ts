// The marks beside the map in the styles that are not the default one: the stage of an issue, the dot
// before its age, and the mark of an error under maintenance.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';

const PRESETS = ['colorblind', 'contrast', 'shapes'] as const;

const keep = (page: Page, preset: string, theme: string) =>
  page.addInitScript(
    ([preset, theme]) => {
      localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
      localStorage.setItem(
        'bbui.preferences',
        JSON.stringify({ version: 1, nodeMapStyle: { preset, states: {} } })
      );
    },
    [preset, theme]
  );

/** The marks inside `name`, as drawn: the last one is on top of the others. */
const marksIn = (page: Page, name: RegExp) =>
  page
    .getByRole('button', { name })
    .first()
    .evaluate((cell) => {
      const mark = [...cell.querySelectorAll('span')].at(-1)!;
      const [style, box] = [getComputedStyle(mark), cell.getBoundingClientRect()];
      const own = mark.getBoundingClientRect();
      return {
        turned: style.rotate === '45deg',
        color: style.backgroundColor,
        border: style.borderTopStyle === 'solid' && parseFloat(style.borderTopWidth) >= 1,
        inside: own.left >= box.left && own.right <= box.right && own.top >= box.top,
      };
    });

for (const preset of PRESETS) {
  test(`an error under maintenance is an outlined diamond on the map with ${preset}`, async ({
    page,
  }) => {
    await keep(page, preset, 'deep-blue');
    await page.goto('/');
    const hidden = await marksIn(page, /^c017, Maintenance, error under maintenance$/);
    expect(hidden).toMatchObject({ turned: true, border: true, inside: true });
    const error = await marksIn(page, /, Error$/);
    // With Shapes only an error is gray like the rest: the mark has a stronger one.
    if (preset === 'shapes') expect(hidden.color).not.toBe(error.color);
    else expect(hidden.color).toBe(error.color);
  });
}

test('with Shapes only, that mark stays in sight in forced colors against the theme', async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await keep(page, 'shapes', 'light');
  await page.goto('/');
  const { color } = await marksIn(page, /^c017, Maintenance, error under maintenance$/);
  const canvas = await page.evaluate(() => {
    const box = document.body.appendChild(document.createElement('i'));
    box.style.cssText = 'forced-color-adjust: none; color: CanvasText; background: Canvas';
    const { color, backgroundColor } = getComputedStyle(box);
    return { color, backgroundColor };
  });
  expect(canvas.color).not.toBe(canvas.backgroundColor);
  expect(color).toBe(canvas.color);
});

for (const theme of ['deep-blue', 'dark', 'light', 'sand']) {
  for (const preset of PRESETS) {
    test(`axe finds nothing in Now with ${preset} in the ${theme} theme`, async ({ page }) => {
      await keep(page, preset, theme);
      await page.goto('/operations');
      await expect(page.getByRole('cell', { name: 'Detected', exact: true }).first()).toBeVisible();
      await expect(page.getByRole('cell', { name: /^Maintenance/ }).first()).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    });
  }
}
