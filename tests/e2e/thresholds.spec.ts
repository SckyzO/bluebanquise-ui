import { expect, test, type Locator } from '@playwright/test';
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

/**
 * The edges of `tooltip` that something hides: a box that clips it, a neighbour drawn above it, or
 * the end of the window. The point just inside each edge must hit the tooltip, which lets the
 * pointer through the rest of the time.
 */
const hiddenEdges = (tooltip: Locator) =>
  tooltip.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const points = {
      left: [left + 3, y],
      right: [right - 3, y],
      top: [x, top + 3],
      bottom: [x, bottom - 3],
    };
    el.style.pointerEvents = 'auto';
    const hidden = Object.entries(points)
      .filter(([, [x, y]]) => !el.contains(document.elementFromPoint(x!, y!)))
      .map(([edge]) => edge);
    el.style.pointerEvents = '';
    return hidden;
  });

// The tooltip of a chart is taller than what is left under it, and the Power chart is the last of its
// card: nothing hides it, and the page does not scroll sideways for it.
for (const width of [390, 768, 1024, 1280, 1440, 1600, 1920, 2560]) {
  test(`at ${width} px, a chart's tooltip shows its thresholds in full`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/hosts/mg1');
    for (const { name, rows } of [
      { name: /^Memory used, /, rows: [/^Memory used\d+ %$/, /^Warning90 %$/, /^Critical95 %$/] },
      {
        name: /^Temperature, /,
        rows: [/^Temperature\d+ °C$/, /^Warning75 °C$/, /^Critical85 °C$/],
      },
      // No alert rule: a single line.
      { name: /^Power \(BMC\), /, rows: [/^Power \(BMC\)\d+ W$/] },
    ]) {
      // The name is the drawing's: the tooltip is beside it, in the same wrapper.
      const chart = page.locator('.recharts-wrapper', { has: page.getByLabel(name) });
      await expect(chart.locator('.recharts-reference-line')).toHaveCount(rows.length - 1);
      // Room under the chart, so that only a card could hide the tooltip.
      await chart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      // The plot: beside it, on the value axis, there is no tooltip.
      const grid = chart.locator('.recharts-cartesian-grid');
      const [frame, plot] = [(await chart.boundingBox())!, (await grid.boundingBox())!];
      const tooltip = chart.getByRole('status');
      for (const at of [0.1, 0.9]) {
        await chart.hover({
          position: { x: plot.x - frame.x + plot.width * at, y: frame.height / 2 },
        });
        await expect(tooltip.getByRole('listitem')).toHaveText(rows);
        // The time, then each row on one line: 18 px each, 4 px apart, in a padding of 10 px.
        expect((await tooltip.boundingBox())!.height).toBeLessThan(24 + 22 * (rows.length + 1));
        await expect.poll(() => hiddenEdges(tooltip)).toEqual([]);
        expect(await scrollWidths(page, width)).toEqual([]);
      }
    }
  });
}
