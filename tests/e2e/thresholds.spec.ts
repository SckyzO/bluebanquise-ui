import { expect, test } from '@playwright/test';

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
