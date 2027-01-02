import { expect, test, type Page } from '@playwright/test';
import type { BbuiBoard } from '../../../src/data/wire';
import { AKIM, JDOE, MLEFEVRE, read, send } from './helpers';

// The planned maintenances on a live site: BBUI has its account on the packs, so its pages plan them.
// The plan is for tomorrow, and cancelled at the end: nothing happens to its nodes.

const SET = 'c[201-204]';
/** Two reads of the board, one every 10 s. */
const NEXT_BOARD = { timeout: 25_000 };

const PLANNED = 'operations?tab=planned';
/** By its whole name: the question that cancels a plan has the plan's name in its own. */
const panel = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
/** The list of the next 7 days, which a narrow window shows in place of the calendar. */
const inList = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Next 7 days' }).getByRole('listitem').filter({ hasText: name });

const livePlans = async () => {
  const today = new Date().toISOString();
  const { plans } = await read<BbuiBoard>(`bbui/api/v1/board?today=${encodeURIComponent(today)}`);
  return plans.filter((p) => p.hosts === SET && p.state === 'scheduled');
};
test.afterEach(async () => {
  for (const { id } of await livePlans()) {
    await send(`bbui/api/v1/plans/${id}/cancel`, { reason: 'Left by a lab test' });
  }
});

test.use({ httpCredentials: JDOE, viewport: { width: 390, height: 900 } });

test('an operator plans a maintenance, another sees it, a viewer reads no reason, and it is cancelled', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  // Its own each time: the plans of the runs before it stay for 7 days.
  const reason = `PDU swap of the lab test ${Date.now()}`;
  const viewport = { width: 390, height: 900 };
  const others = await Promise.all(
    [MLEFEVRE, AKIM].map((httpCredentials) => browser.newContext({ httpCredentials, viewport }))
  );
  const [mlefevre, akim] = await Promise.all(others.map((context) => context.newPage()));
  await page.goto(PLANNED);
  await expect(page.getByText('BBUI does not run the plans at the moment')).toHaveCount(0);

  await page.getByRole('button', { name: 'Plan a maintenance…' }).click();
  const dialog = panel(page, 'Plan a maintenance');
  await dialog.getByLabel('Nodes').fill(SET);
  await dialog.getByLabel(/^Reason/).fill(reason);
  await dialog.getByRole('button', { name: 'Plan maintenance' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(inList(page, reason)).toBeVisible();

  await mlefevre.goto(PLANNED);
  await expect(inList(mlefevre, reason)).toContainText('4 nodes, jdoe', NEXT_BOARD);

  await akim.goto(PLANNED);
  const name = `Maintenance on ${SET}`;
  await inList(akim, name).getByRole('button').click(NEXT_BOARD);
  const seen = panel(akim, name);
  await expect(seen).toContainText('Scheduled');
  await expect(seen.getByRole('button', { name: 'Cancel…' })).toBeDisabled();
  await expect(akim.getByText(reason)).toHaveCount(0);

  await inList(page, reason).getByRole('button').click();
  await panel(page, reason).getByRole('button', { name: 'Cancel…' }).click();
  const ask = panel(page, `Cancel "${reason}"`);
  await ask.getByLabel(/^Reason/).fill('Vendor late');
  await ask.getByRole('button', { name: 'Cancel the plan' }).click();
  await expect(panel(page, reason)).toContainText('Cancelled');
  await expect(inList(mlefevre, reason)).toHaveCount(0, NEXT_BOARD);
  await expect(panel(akim, name)).toContainText('Cancelled', NEXT_BOARD);

  for (const context of others) await context.close();
});
