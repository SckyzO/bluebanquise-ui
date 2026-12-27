import { existsSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { amAlerts } from '../lab';
import { AKIM, fire, tile } from './helpers';

// Prometheus stops and starts again under an open page. lab/lab.sh does it, since a browser cannot
// reach docker: the two speak through files.

const MARKERS = 'test-results/lab-outage';
const say = (marker: 'ready' | 'seen') => writeFileSync(`${MARKERS}/${marker}`, '');

/** Two alerts of the test: one fires before the page opens, the other while it is open. */
const BEFORE = 'LabFiresBefore';
const DURING = 'LabFiresDuring';

/** The names of the alerts the bell tells of. */
async function notified(page: Page): Promise<string[]> {
  await page.getByRole('button', { name: /^Notifications/ }).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel).toBeVisible();
  const titles = panel.getByText(/ firing$|: \d+ alerts, one notification$/);
  const names = (await titles.allInnerTexts()).map((title) => title.split(/ |:/)[0]!);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return names;
}

/** From the Overview and back: under the banner, the page of Hosts still ends with its table. */
async function expectHostsInTheirFrame(page: Page) {
  const size = page.viewportSize()!;
  // From 1024 px wide, and high enough for the least frame.
  await page.setViewportSize({ width: 1440, height: 900 });
  const nav = (name: string) =>
    page.locator('aside').getByRole('link', { name, exact: true }).click();
  await nav('Hosts');
  await expect(page.getByRole('region', { name: 'Hosts', exact: true })).toBeVisible();
  const hidden = await page
    .getByRole('main')
    .evaluate((main) => main.scrollHeight - main.clientHeight);
  expect(hidden).toBe(0);
  await nav('Overview');
  await page.setViewportSize(size);
}

// A viewer: the Overview lists every firing alert, where it gives an operator the first few.
test.use({ httpCredentials: AKIM });

test('keeps its data while Prometheus is down, and reads it again after', async ({ page }) => {
  // A rule of the lab can fire while the test runs, or just before the page opens: the bell may tell
  // of it, and those are left out. The test's own are dated a minute back, so they stay.
  const opened = Date.now() - 5_000;
  const told = async () => {
    const names = await notified(page);
    const since = (await amAlerts([])).filter((a) => Date.parse(a.startsAt) >= opened);
    return names.filter((name) => !since.some((a) => a.labels.alertname === name));
  };
  await fire([{ labels: { alertname: BEFORE, host: 'c017' }, summary: 'Fired by a test' }]);

  await page.goto('');
  const cpu = tile(page, 'CPU allocated');
  await expect(cpu).toContainText(/\d+\.\d %/, { timeout: 15_000 });
  await expect(page.getByRole('main').getByText(BEFORE).first()).toBeVisible();
  const banner = page.getByRole('main').getByText('Prometheus has not answered');
  await expect(banner).toHaveCount(0);
  await fire([{ labels: { alertname: DURING, host: 'c018' }, summary: 'Fired by a test' }]);
  // The next read, within 10 s, then the 4 s for which the alerts of a name are gathered.
  await expect(page.getByText(`${DURING} firing`).first()).toBeVisible({ timeout: 20_000 });
  say('ready');

  await expect.poll(() => existsSync(`${MARKERS}/stopped`), { timeout: 30_000 }).toBe(true);
  // Two reads that fail, 15 s apart. Nothing answers at the address of a stopped container, so each
  // can take BBUI 10 s.
  await expect(banner).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Showing its last data.')).toBeVisible();
  await expect(cpu).toContainText('Could not refresh');
  await expect(cpu).toContainText(/\d+\.\d %/);
  // Not of what fired before the page opened.
  expect(await told()).toEqual([DURING]);
  await expectHostsInTheirFrame(page);
  await expect(banner).toBeVisible();
  say('seen');

  await expect(banner).toHaveCount(0, { timeout: 60_000 });
  // The restart lost every series: a number with no failed refresh beside it is a new one, which
  // waits for a scrape of slurm_exporter, every 30 s.
  await expect(cpu).not.toContainText('Could not refresh', { timeout: 30_000 });
  await expect(cpu).toContainText(/\d+\.\d %/, { timeout: 60_000 });
  // Nor again of what it told of before the outage.
  expect(await told()).toEqual([DURING]);
});
