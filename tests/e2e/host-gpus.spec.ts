import { expect, test, type Page } from '@playwright/test';
import { boxes } from './helpers';

// The GPUs section of a host with GPUs (g042 has four), its link, its Overview card, and the GPU
// scenario's Xid. What the unit tests cannot say: real routes, a real chart and the Director.

const sections = (page: Page) => page.getByRole('navigation', { name: 'Host sections' });
const gpusLink = (page: Page) => sections(page).getByRole('link', { name: /^GPUs/ });
const KEYS = [
  'gpuTemperature',
  'gpuMemoryTemperature',
  'gpuUtilization',
  'gpuMemoryUsed',
  'gpuPowerW',
  'gpuSmClock',
] as const;

test('g042 has a GPUs link and c017 has none', async ({ page }) => {
  await page.goto('/hosts/g042');
  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();
  await expect(sections(page).getByRole('link')).toHaveCount(9);
  await expect(gpusLink(page)).toBeVisible();
  // The link follows Metrics.
  const names = await sections(page).getByRole('link').allInnerTexts();
  expect(names.indexOf('Metrics') + 1).toBe(names.findIndex((n) => n.startsWith('GPUs')));

  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(sections(page).getByRole('link', { name: /^Metrics/ })).toBeVisible();
  await expect(sections(page).getByRole('link')).toHaveCount(8);
  await expect(gpusLink(page)).toHaveCount(0);
});

test("g042's GPUs section: four rows, a total, six charts, the threshold on the temperature", async ({
  page,
}) => {
  // Six charts, each polled: under the whole suite's load this takes more than the default 30 s.
  test.setTimeout(60_000);
  await page.goto('/hosts/g042/gpus');
  const panel = page.getByRole('region', { name: 'GPUs', exact: true });
  await expect(panel).toBeVisible();
  // Four GPUs and the total row, none in trouble when healthy.
  await expect(panel.getByRole('row').filter({ hasText: /^GPU \d/ })).toHaveCount(4);
  await expect(panel.getByRole('row').filter({ hasText: /^4 GPUs/ })).toHaveCount(1);
  await expect(panel.locator('tr[data-trouble]')).toHaveCount(0);
  // As high as the rows of the other tables, with the Density of Customize.
  const heights = await panel
    .getByRole('row')
    .filter({ hasText: /^GPU \d/ })
    .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(48);
    expect(height).toBeLessThanOrEqual(51);
  }
  for (const key of KEYS) {
    const card = page.locator(`[data-gpu-metric="${key}"]`);
    await expect(card, key).toBeVisible();
    await expect(card.locator('.recharts-yAxis'), key).toHaveCount(1);
    await expect(card.locator('.recharts-xAxis'), key).toHaveCount(1);
    await expect(card.locator('.recharts-reference-line'), key).toHaveCount(
      key === 'gpuTemperature' ? 1 : 0
    );
    // Cosmos's charts give the line's label the class `recharts-reference-label` (reference.tsx).
    await expect(card.locator('.recharts-reference-label'), key).toHaveCount(
      key === 'gpuTemperature' ? 1 : 0
    );
    const ticks = card.locator('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value');
    expect(await ticks.count(), key).toBeGreaterThanOrEqual(2);
    for (const text of await ticks.allTextContents()) expect(text, key).toMatch(/^\d\d:\d[05]$/);
  }
  // The temperature's line says what it is, and the card's head gives its key, as Metrics does.
  const temperature = page.locator('[data-gpu-metric="gpuTemperature"]');
  await expect(temperature.locator('.recharts-reference-label')).toContainText(
    'gpu_nvidia probe fails above 85 °C'
  );
  await expect(temperature.getByText('warn above 85 °C')).toBeVisible();
});

test('the legend of a chart takes nothing from its curves, and hides one at a click', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/hosts/g042/gpus');
  for (const width of [2560, 1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const key of KEYS) {
      const card = page.locator(`[data-gpu-metric="${key}"]`);
      const chart = card.locator('.recharts-wrapper');
      const legend = card.locator('.recharts-legend-wrapper');
      // The legend is over the chart, which keeps its 168 px, axis included, however many lines the
      // legend takes.
      await expect(async () => {
        const [plot, names] = await boxes(page, chart, legend);
        expect(Math.round(plot.height)).toBe(168);
        expect(names.height).toBeGreaterThan(0);
        expect(names.y + names.height).toBeLessThanOrEqual(plot.y + 1);
      }, `${key} at ${width} px`).toPass({ timeout: 10_000 });
    }
  }
  const power = page.locator('[data-gpu-metric="gpuPowerW"]');
  const curves = power.locator('.recharts-area-curve');
  const entry = power.getByRole('button', { name: /^GPU 2/ });
  await expect(curves).toHaveCount(4);
  await entry.click();
  await expect(entry).toHaveAttribute('aria-pressed', 'false');
  await expect(curves).toHaveCount(3);
  await entry.click();
  await expect(curves).toHaveCount(4);
});

test('the GPU scenario marks GPU 2 and counts it on the link', async ({ page }) => {
  // As scenario.spec.ts: the Director's clicks and the section's six polled charts share the load.
  test.setTimeout(60_000);
  await page.goto('/hosts/g042/gpus');
  const panel = page.getByRole('region', { name: 'GPUs', exact: true });
  await expect(panel.getByRole('row').filter({ hasText: /^GPU \d/ })).toHaveCount(4);
  await expect(gpusLink(page)).toHaveAccessibleName('GPUs');

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'GPU failure on g042' }).click();
  // Follow off: the steps do not take the page away from the section.
  const follow = page.getByLabel('Follow');
  await follow.click();
  await expect(follow).not.toBeChecked();
  const next = page.getByRole('button', { name: /^(Start|Next step)$/ });
  const steps = page
    .getByRole('region', { name: 'Director' })
    .getByRole('list', { name: 'Steps' })
    .getByRole('listitem');
  for (let i = 0; i < 2; i++) {
    await next.click();
    await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
    await expect(page.getByText('Step refused')).toHaveCount(0);
  }

  const row = panel.getByRole('row').filter({ hasText: /^GPU 2/ });
  await expect(row.getByText('Xid 79 · fallen off the bus')).toBeVisible();
  await expect(row).toHaveAttribute('data-trouble', '');
  await expect(gpusLink(page)).toHaveAccessibleName(/^GPUs\s*: 1 of 4 in trouble$/);
  await expect(gpusLink(page)).toContainText('1');
});

test('the Overview card on g042, not on c017', async ({ page }) => {
  await page.goto('/hosts/g042');
  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();
  const card = page.getByRole('region', { name: 'GPUs', exact: true });
  await expect(card).toBeVisible();
  await expect(card.getByRole('listitem')).toHaveCount(4);
  // It follows Metrics in the reading order.
  const titles = await page.locator('main section h2').allTextContents();
  expect(titles.indexOf('GPUs')).toBe(titles.indexOf('Metrics') + 1);

  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(sections(page)).toBeVisible();
  await expect(page.getByRole('region', { name: 'GPUs', exact: true })).toHaveCount(0);
});

test('/hosts/c017/gpus goes to the Overview', async ({ page }) => {
  await page.goto('/hosts/c017/gpus?range=6h');
  await expect(page).toHaveURL(/\/hosts\/c017\?range=6h$/);
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(sections(page).getByRole('link', { name: /^Overview/ })).toHaveAttribute(
    'aria-current',
    'page'
  );
});
