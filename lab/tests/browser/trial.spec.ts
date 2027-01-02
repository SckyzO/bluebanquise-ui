import { expect, test, type Page } from '@playwright/test';
import { JDOE, propose } from './helpers';

// "Add a probe" on a Prometheus query, on a live site: the trial asks the lab's Prometheus.

const panel = (page: Page) => page.getByRole('dialog', { name: 'Add a probe' });
const copyLines = (page: Page) => panel(page).getByRole('button', { name: 'Copy the lines' });

/** The first example, on some GPU nodes: a site that gives no groups has it on Hosts itself. */
async function tryOnGpus(page: Page) {
  await page.goto('hosts');
  const groups = page.getByRole('tab', { name: /^Groups/ });
  const add = page.getByRole('button', { name: 'Add a probe…' });
  await expect(groups.or(add).first()).toBeVisible();
  if (await groups.isVisible()) await groups.click();
  await add.click();
  await panel(page).getByRole('radio', { name: 'Prometheus query' }).click();
  await panel(page).getByRole('button', { name: 'GPU memory temperature' }).click();
  await panel(page).getByRole('radio', { name: 'Some hosts' }).click();
  await panel(page).getByRole('textbox', { name: 'Hosts' }).fill('g[001-010]');
}

test.use({ httpCredentials: JDOE });
test.afterEach(() => propose(true));

test('says what a query would do on the hosts, and gives its lines', async ({ page }) => {
  await tryOnGpus(page);
  await expect(panel(page)).toContainText(
    /No host would fail\. 10 of 10 have a value\. The highest now is g0\d\d, at \d+/
  );
  // The points are those of each half hour: a lab that has just started may have none yet.
  await expect(panel(page)).toContainText(
    /No pass would have failed\.|Prometheus has no point of the last 7 days\./
  );
  await expect(copyLines(page)).toBeEnabled();

  // The words of Prometheus, under the query.
  const query = panel(page).getByRole('textbox', { name: 'Query' });
  await query.fill('max by (host (');
  await query.press('Enter');
  await expect(query).toHaveAccessibleDescription(/parse error/);
  await expect(copyLines(page)).toBeDisabled();
});

test('tries a query on a site without the probe, and gives no lines', async ({ page }) => {
  await propose(false);
  await tryOnGpus(page);
  await expect(panel(page)).toContainText('No host would fail. 10 of 10 have a value.');
  await expect(panel(page)).toContainText(
    "This site's Supervision has no probe on a Prometheus query yet."
  );
  await expect(copyLines(page)).toBeDisabled();
});
