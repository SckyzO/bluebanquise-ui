import { expect, test } from '@playwright/test';
import { scrollWidths } from './helpers';

test("mg1's memory alert goes from pending to firing beside its chart", async ({ page }) => {
  // The rule's 5 minutes end 95 s after the demo opens: the page's clock is moved past them.
  await page.clock.install();
  await page.goto('/hosts/mg1/metrics');
  const memory = page.locator('[data-metric="memory"]');
  await expect(memory).toContainText('Pending HostOutOfMemory, warning, fires in 2 min');
  await page.clock.fastForward('01:35');
  await expect(memory).toContainText('Firing HostOutOfMemory, warning, for 0 min');
  await expect(memory).not.toContainText('Pending');
});

// What the unit tests cannot say: the tooltip the pointer opens lists the thresholds under the value.
for (const { url, card, rows } of [
  {
    url: '/hosts/mg1/metrics',
    card: '[data-metric="memory"]',
    rows: [/^Memory used\d+ %$/, /^Warning90 %$/, /^Critical95 %$/],
  },
  {
    url: '/hosts/g042/gpus',
    card: '[data-gpu-metric="gpuTemperature"]',
    rows: [/^GPU 0/, /^GPU 1/, /^GPU 2/, /^GPU 3/, /^Warning85 °C$/],
  },
]) {
  test(`the tooltip of a chart of ${url} lists its thresholds`, async ({ page }) => {
    await page.goto(url);
    const chart = page.locator(card);
    // Drawn, not visible: a horizontal line has no height, so Playwright counts it as hidden.
    await expect(chart.locator('.recharts-reference-line')).not.toHaveCount(0);
    await chart.locator('.recharts-surface').first().hover();
    await expect(
      chart.locator('.recharts-tooltip-wrapper [role="status"]').getByRole('listitem')
    ).toHaveText(rows);
  });
}

// The tooltip of a tile is wider and taller than what is left of the tile, and on a phone the card
// ends just under it: no card cuts it, nor the page's edge, and the
// page does not scroll sideways for it.
for (const width of [390, 768, 1024, 1440, 2560]) {
  test(`at ${width} px, a tile's tooltip shows its thresholds in full`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/hosts/mg1');
    for (const { name, rows } of [
      { name: /^Memory used, /, rows: [/^Memory used\d+ %$/, /^Warning90 %$/, /^Critical95 %$/] },
      {
        name: /^Temperature, /,
        rows: [/^Temperature\d+ °C$/, /^Warning75 °C$/, /^Critical85 °C$/],
      },
    ]) {
      // The name is the drawing's: the tooltip is beside it, in the same wrapper.
      const chart = page.locator('.recharts-wrapper', { has: page.getByLabel(name) });
      await expect(chart.locator('.recharts-reference-line')).toHaveCount(2);
      // Room under the chart, so that only a card could hide the tooltip.
      await chart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const { width: w, height: h } = (await chart.boundingBox())!;
      const tooltip = chart.getByRole('status');
      for (const at of [0.1, 0.9]) {
        await chart.hover({ position: { x: w * at, y: h / 2 } });
        await expect(tooltip.getByRole('listitem')).toHaveText(rows);
        await expect(tooltip).toBeInViewport({ ratio: 0.99 });
        expect(await scrollWidths(page, width)).toEqual([]);
      }
    }
  });
}
