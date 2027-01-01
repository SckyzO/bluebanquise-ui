import { expect, test, type Page } from '@playwright/test';
import { amAlerts } from '../lab';
import { AKIM, fire, outage, tile } from './helpers';

// Prometheus stops and starts again under an open page.

/** Two alerts of the test: one fires before the page opens, the other while it is open. */
const BEFORE = 'LabFiresBefore';
const DURING = 'LabFiresDuring';

/** The lines of the bell that say this. */
async function linesOf(page: Page, words: RegExp): Promise<string[]> {
  await page.getByRole('button', { name: /^Notifications/ }).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel).toBeVisible();
  const lines = await panel.getByText(words).allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return lines;
}

/** The names of the alerts the bell tells of. */
const notified = async (page: Page) =>
  (await linesOf(page, / firing$|: \d+ alerts, one notification$/)).map(
    (title) => title.split(/ |:/)[0]!
  );

/** What the bell says of the services, the newest first. */
const ofServices = (page: Page) =>
  linesOf(page, / (does|do) not answer$| answers? again$|^After .* without an answer\.$/);

/** The marks of the last 24 hours in the window of the services, each in words. */
async function marksOf(page: Page): Promise<Record<string, string>> {
  await page.getByRole('button', { name: /services OK$/ }).click();
  const panel = page.getByRole('dialog', { name: 'Services' });
  await expect(panel.getByRole('img')).toHaveCount(3);
  const lines = await panel.getByRole('listitem').all();
  const all: Record<string, string> = {};
  for (const line of lines) {
    const marks = line.getByRole('img');
    if ((await marks.count()) === 0) continue;
    const name = (await line.innerText()).split('\n')[0]!;
    all[name] = (await marks.getAttribute('aria-label'))!;
  }
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return all;
}

const nav = (page: Page, name: string) =>
  page.locator('aside').getByRole('link', { name, exact: true }).click();

/** From the Overview and back: under the banner, the page of Hosts still ends with its table. */
async function expectHostsInTheirFrame(page: Page) {
  const size = page.viewportSize()!;
  // From 1024 px wide, and high enough for the least frame.
  await page.setViewportSize({ width: 1440, height: 900 });
  await nav(page, 'Hosts');
  await expect(page.getByRole('region', { name: 'Hosts', exact: true })).toBeVisible();
  const hidden = await page
    .getByRole('main')
    .evaluate((main) => main.scrollHeight - main.clientHeight);
  expect(hidden).toBe(0);
  await nav(page, 'Overview');
  await page.setViewportSize(size);
}

/** The CPUs and the GPUs, each with its number. */
const BOTH = /\d+\s%\s?CPU.*\d+\s%\s?GPU/;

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
  const allocated = tile(page, 'CPU and GPU allocated');
  await expect(allocated).toContainText(BOTH, { timeout: 30_000 });
  // The page has read what fired before it opened.
  await nav(page, 'Alerts');
  await expect(page.locator(`[data-group="${BEFORE}"]`)).toBeVisible();
  await nav(page, 'Overview');
  const banner = page.getByRole('main').getByText('Prometheus has not answered');
  await expect(banner).toHaveCount(0);
  await fire([{ labels: { alertname: DURING, host: 'c018' }, summary: 'Fired by a test' }]);
  // The next read, within 10 s, then the 4 s for which the alerts of a name are gathered.
  await expect(page.getByText(`${DURING} firing`).first()).toBeVisible({ timeout: 20_000 });
  // Prometheus is as young as the lab: most half hours are not known.
  const before = await marksOf(page);
  const young = expect.stringMatching(/not known in \d+/);
  expect(before).toEqual({ Supervision: young, Alertmanager: young, Prometheus: young });
  outage.say('ready');

  await outage.stopped();
  // Two reads that fail, 15 s apart. Nothing answers at the address of a stopped container, so each
  // can take BBUI 10 s.
  await expect(banner).toBeVisible({ timeout: 60_000 });
  expect(await ofServices(page)).toEqual(['Prometheus does not answer']);
  await expect(
    page.getByText('No charts, no CPU and GPU numbers, and no new alert can fire.').first()
  ).toBeVisible();
  // The tile asks every 15 s too, at times of its own.
  await expect(allocated).toContainText('Could not refresh', { timeout: 30_000 });
  await expect(allocated).toContainText(BOTH);
  // Not of what fired before the page opened.
  expect(await told()).toEqual([DURING]);
  // The window keeps the marks it had, and the last one of Prometheus follows the present.
  expect(await marksOf(page)).toEqual({
    ...before,
    Prometheus: expect.stringMatching(/^Down in \d+ of the last 48 half hours/),
  });
  await expectHostsInTheirFrame(page);
  await expect(banner).toBeVisible();
  outage.say('seen');

  await expect(banner).toHaveCount(0, { timeout: 60_000 });
  // The restart lost every series: a number with no failed refresh beside it is a new one. Until
  // then the tile has no GPU, nor the name it is found by. It waits for a scrape of slurm_exporter,
  // every 30 s, then for a read of the page, every 15 s.
  await expect(allocated).not.toContainText('Could not refresh', { timeout: 60_000 });
  await expect(allocated).toContainText(BOTH, { timeout: 60_000 });
  expect(await ofServices(page)).toEqual([
    'Prometheus answers again',
    expect.stringMatching(/^After (\d+ seconds|1 minute|\d+ minutes) without an answer\.$/),
    'Prometheus does not answer',
  ]);
  // Nor again of what it told of before the outage.
  expect(await told()).toEqual([DURING]);
});
