import { expect, test, type Page } from '@playwright/test';
import type { BbuiBoard } from '../../../src/data/wire';
import { JDOE } from './helpers';

// The counter of what is new, beside the title, when a source stops answering: on a phone it is its
// triangle alone, so that the page does not move.

test.use({ httpCredentials: JDOE, viewport: { width: 390, height: 844 } });

/** From the title to the tabs: a banner above moves both. */
const titleToTabs = (page: Page) =>
  page.evaluate(() => {
    const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
    return top('main [role="tablist"]') - top('main h1');
  });

test('takes the line of the title and no more on a phone, when Alertmanager stops answering', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // Nothing is new: the visit is always now.
  await page.route('**/webui/bbui/api/v1/board*', async (route) => {
    const headers = route.request().headers();
    // Whole each time: "not modified" has no board.
    delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const board = (await response.json()) as BbuiBoard;
    const me = { ...board.me, last_visit: new Date().toISOString() };
    const since_last_visit = { notes: 0, maintenances: 0 };
    await route.fulfill({ response, json: { ...board, me, since_last_visit } });
  });
  const boardRead = page.waitForResponse(/\/webui\/bbui\/api\/v1\/board/);
  const alertsRead = page.waitForResponse(/\/relay\/alertmanager\/api\/v2\/alerts/);
  await page.goto('operations');
  await Promise.all([boardRead, alertsRead]);
  await expect(page.getByText(/^.+, 488 hosts\. You are jdoe \(operator\)\.$/)).toBeVisible();
  const counter = page.getByRole('button', { name: /^(\d+ new|News not known)$/ });
  await expect(counter).toHaveCount(0);
  const before = await titleToTabs(page);

  await page.route('**/relay/alertmanager/api/v2/alerts*', (route) => route.abort());
  // Two reads that fail, 10 s apart.
  await expect(counter).toHaveAccessibleName('News not known', { timeout: 30_000 });
  expect(await titleToTabs(page)).toBe(before);
  await counter.click();
  await expect(page.getByRole('dialog', { name: /^New since / })).toContainText(
    'What is new is not known: Alertmanager has not answered for '
  );
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
