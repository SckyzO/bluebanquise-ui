import { expect, test, type Locator } from '@playwright/test';
import { expand, fold } from '../../../src/data/nodeset';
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

test.describe('Reassign… on 147 nodes', () => {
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
    { holders: [JDOE], says: (set: string) => `${set} have been assigned to jdoe since` },
    {
      holders: [ALICE, JDOE],
      says: (set: string) =>
        `These nodes are assigned to alice and jdoe: ${set}. Reassign them to you?`,
    },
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
      const takeOver = page.getByRole('button', { name: /^Reassign…/ });
      await expect(takeOver).toBeVisible({ timeout: 25_000 });
      // A few of the 147 can have another issue, more serious: they are in its row.
      const set = (await takeOver.getAttribute('aria-label'))!.replace('Reassign… ', '');
      const count = expand(set).length;
      expect(count).toBeGreaterThan(100);
      await takeOver.click();
      const ask = page.getByRole('alertdialog');
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await expect.soft(ask.getByRole('heading')).toHaveText(`Reassign ${count} nodes to you?`);
        await expect.soft(ask).toContainText(says(set));
        expect.soft(await overrun(ask), `${size.width} px`).toBe(0);
        for (const name of ['Cancel', 'Reassign']) {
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
    await page.route(/\/webui\/bbui\/(api|relay)\//, async (route) => {
      const response = await route.fetch();
      // The page corrects its clock by this header: without it, its time is the one this test sets.
      const headers = response.headers();
      delete headers.date;
      if (!route.request().url().endsWith('/prometheus/api/v1/alerts')) {
        return route.fulfill({ response, headers });
      }
      const answer = (await response.json()) as PromAlertsResponse;
      const lost = ODD.map((host) => ({
        labels: { alertname: 'LabNeverReached', severity: 'warning', host },
        annotations: {},
        state: 'firing' as const,
        activeAt: '2026-12-29T00:00:00Z',
        value: '1e+00',
      }));
      const alerts = [...answer.data.alerts, ...lost];
      return route.fulfill({ response, headers, json: { ...answer, data: { alerts } } });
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
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
