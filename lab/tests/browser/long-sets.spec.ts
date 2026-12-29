import { expect, test, type Locator } from '@playwright/test';
import { fold } from '../../../src/data/nodeset';
import type { PromAlertsResponse } from '../../../src/data/wire';
import { ALICE, claimAs, fire, JDOE, MLEFEVRE, releaseAs, resolve } from './helpers';

// A long set of nodes that does not fold, where only a live site can show it: the question of Take
// over…, which needs nodes that others hold, and the band of Alerts, which needs a Prometheus and an
// Alertmanager that disagree. The other places are in tests/e2e/long-sets.spec.ts.

/** Every other node of 293: 147, whose folded set has 590 characters. */
const ODD = Array.from({ length: 147 }, (_, i) => `c${String(2 * i + 1).padStart(3, '0')}`);
const MANY = fold(ODD);
const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

/** How far the text of a box goes past its sides, in px: 0 when it stays inside. */
const overrun = (box: Locator) =>
  box.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    const { left, right } = el.getBoundingClientRect();
    const past = [...text.getClientRects()].map((r) => Math.max(r.right - right, left - r.left));
    return Math.max(0, ...past.map(Math.round));
  });

test.describe('Take over… on 147 nodes', () => {
  test.use({ httpCredentials: MLEFEVRE });
  const NAME = 'LabLongSet';
  const alerts = ODD.map((host) => ({
    labels: { alertname: NAME, severity: 'warning', host },
    summary: 'Fired by a test of the long sets',
  }));
  test.beforeAll(() => fire(alerts));
  test.afterAll(async () => {
    await releaseAs(JDOE, ODD);
    await releaseAs(ALICE, ODD);
    await resolve(alerts);
  });

  for (const { holders, says } of [
    { holders: [JDOE], says: `jdoe is on ${MANY} since` },
    { holders: [ALICE, JDOE], says: `alice and jdoe are on these nodes: ${MANY}. Take over?` },
  ]) {
    test(`counts them in its title and names them under it, held by ${holders.length}`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await claimAs(JDOE, ODD);
      if (holders.includes(ALICE)) await claimAs(ALICE, ODD.slice(0, 70));
      await page.setViewportSize(SIZES[0]!);
      await page.goto(`operations?q=${NAME}`);
      // The alerts, then the claims, each read every 10 s.
      await page.getByRole('button', { name: /^Take over…/ }).click({ timeout: 25_000 });
      const ask = page.getByRole('alertdialog');
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await expect.soft(ask.getByRole('heading')).toHaveText('Take over 147 nodes?');
        await expect.soft(ask).toContainText(says);
        expect.soft(await overrun(ask), `${size.width} px`).toBe(0);
        for (const name of ['Cancel', 'Take over']) {
          const button = ask.getByRole('button', { name, exact: true });
          await expect.soft(button).toBeInViewport({ ratio: 1 });
        }
      }
    });
  }
});

test.describe('the band of the alerts that have not reached Alertmanager', () => {
  test.use({ httpCredentials: JDOE });

  test('names 147 nodes whole, in its frame', async ({ page }) => {
    test.setTimeout(90_000);
    // Prometheus says that they fire; Alertmanager, left as it is, has none of them.
    await page.route('**/relay/prometheus/api/v1/alerts', async (route) => {
      const answer = (await (await route.fetch()).json()) as PromAlertsResponse;
      const lost = ODD.map((host) => ({
        labels: { alertname: 'LabNeverReached', severity: 'warning', host },
        annotations: {},
        state: 'firing' as const,
        activeAt: '2026-12-29T00:00:00Z',
        value: '1e+00',
      }));
      const alerts = [...answer.data.alerts, ...lost];
      await route.fulfill({ json: { ...answer, data: { alerts } } });
    });
    await page.clock.install();
    await page.goto('alerts');
    const band = page.getByRole('alert').filter({ hasText: 'reached Alertmanager' });
    // Two minutes of the page's own clock, whose reads need real answers between its steps.
    await expect(async () => {
      await page.clock.runFor(5_000);
      await expect(band).toBeVisible({ timeout: 100 });
    }).toPass({ intervals: [100] });
    await expect(band).toContainText(`LabNeverReached on ${MANY}`);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      expect.soft(await overrun(band), `${size.width} px`).toBe(0);
    }
  });
});
