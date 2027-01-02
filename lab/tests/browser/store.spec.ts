import { expect, test, type Page } from '@playwright/test';
import type { BbuiBoard } from '../../../src/data/wire';
import {
  addNote,
  AKIM,
  ALICE,
  cellOfNow as cell,
  claim,
  endMaintenance,
  fire,
  JDOE,
  MLEFEVRE,
  release,
  resolve,
  rowsOfNow as rows,
  startMaintenance,
} from './helpers';

// BBUI's own store on a live site: what one reader writes, and who sees it. The store outlives a
// reset of the site, so each test has a host of its own, and a text of its own each time.

const API = '/webui/bbui/api/v1/';
/** Two reads of the board, one every 10 s. */
const NEXT_BOARD = { timeout: 25_000 };

/** An issue on a host: an alert of its own name, since one name on several hosts is one issue. */
const alertOn = (host: string) => ({
  labels: { alertname: `LabStore_${host}`, severity: 'warning', host },
  summary: 'Fired by a test of the store',
});
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });
const panel = (page: Page) => page.getByRole('dialog');
const journalOf = (page: Page, host: string) =>
  page.getByRole('list', { name: `Journal of ${host}` }).getByRole('listitem');
const noteField = (page: Page) => page.getByRole('textbox', { name: 'Add a note for the team' });
const add = (page: Page) => page.getByRole('button', { name: 'Add', exact: true });

// The tests share one site: each says here how to leave it as it was, before it changes it.
let undo: (() => Promise<void>)[] = [];
test.afterEach(async () => {
  const steps = undo;
  undo = [];
  for (const step of steps) await step();
});
async function openIssue(host: string) {
  undo.push(() => resolve([alertOn(host)]));
  await fire([alertOn(host)]);
}

test.describe('an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('takes an issue on Now, and another operator sees who has it', async ({ page, browser }) => {
    test.setTimeout(90_000);
    const host = 'c101';
    await openIssue(host);
    const context = await browser.newContext({ httpCredentials: MLEFEVRE });
    const other = await context.newPage();
    for (const reader of [page, other]) {
      await reader.goto(`operations?q=${host}`);
      await expect(await cell(reader, 'Who')).toHaveText('unassigned', NEXT_BOARD);
    }

    undo.push(() => release(host));
    await page.getByRole('button', { name: `Assign to me ${host}` }).click();
    await expect(await cell(page, 'Who')).toHaveText(/you$/);
    await expect(await cell(page, 'Stage')).toHaveText('Assigned, yours');
    await expect(toast(page, `${host} is assigned to you`)).toBeVisible();

    await expect(await cell(other, 'Who')).toHaveText(/jdoe$/, NEXT_BOARD);
    await expect(await cell(other, 'Stage')).toHaveText('Assigned');
    await expect(other.getByRole('button', { name: `Reassign… ${host}` })).toBeEnabled();

    await rows(page).click();
    await panel(page).getByRole('button', { name: 'Unassign' }).click();
    await expect(await cell(page, 'Who')).toHaveText('unassigned');
    await context.close();
  });

  test('writes a note, which is in the Journal of its host, in that of Operations and in the thread of its issue', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const host = 'c102';
    const text = `fan 3 noisy, says the lab test ${Date.now()}`;
    await openIssue(host);
    await page.goto(`hosts/${host}/journal`);
    await noteField(page).fill(text);
    await add(page).click();
    const line = journalOf(page, host).filter({ hasText: text });
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('NOTE');
    await expect(line).toContainText('jdoe');
    await expect(toast(page, `Note added to ${host}`)).toBeVisible();
    await expect(noteField(page)).toHaveValue('');

    await page.goto(`operations?tab=journal&node=${host}`);
    const entry = page
      .getByRole('table', { name: 'Journal' })
      .getByRole('row')
      .filter({ hasText: text });
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText(host);
    await expect(entry).toContainText('you');

    await page.goto(`operations?issue=${host}`);
    await expect(panel(page).getByRole('list', { name: 'Thread' })).toContainText(text, NEXT_BOARD);
  });

  test('writes a repair down, which is a step of the way back from a maintenance', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Not a Slurm node, so nothing to drain: the record is the first step.
    const host = 'io03';
    const text = `disk 4 swapped by the lab test ${Date.now()}`;
    undo.push(() => endMaintenance(host));
    await startMaintenance(host, 'held by the lab test of the store');
    await page.goto(`operations?q=${host}`);
    // The summary that names the host is read every 30 s.
    await expect(await cell(page, 'Last update')).toHaveText(
      'step 1 of 4: Write down what was done',
      { timeout: 45_000 }
    );

    await page.goto(`hosts/${host}/journal`);
    await page.getByRole('combobox', { name: 'Kind of line' }).selectOption('Logbook entry');
    await page.getByRole('textbox', { name: 'What was done' }).fill(text);
    await add(page).click();
    const dialog = page.getByRole('dialog', { name: `Add a logbook entry for ${host}` });
    await dialog.getByRole('textbox', { name: 'Ticket or RMA' }).fill('RMA 4471');
    await dialog.getByRole('button', { name: 'Add entry' }).click();
    await expect(dialog).toHaveCount(0);
    const line = journalOf(page, host).filter({ hasText: text });
    await expect(line).toContainText('LOGBOOK');
    await expect(line).toContainText('RMA 4471');

    await page
      .getByRole('navigation', { name: 'Host sections' })
      .getByRole('link', { name: 'Overview', exact: true })
      .click();
    const back = page.getByRole('region', { name: 'Back to production' });
    await expect(back).toContainText(`by jdoe: ${text}`);
    await expect(back.getByRole('list', { name: 'Steps' })).not.toContainText('write down');

    await page.goto(`operations?q=${host}`);
    await expect(await cell(page, 'Last update')).toHaveText('step 2 of 4: Probe now', NEXT_BOARD);
  });

  test("is told when BBUI's store does not answer, and keeps the note it could not send", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const host = 'c105';
    const text = `written during an outage by the lab test ${Date.now()}`;
    await page.goto(`hosts/${host}/journal`);
    await expect(page.getByRole('button', { name: 'jdoe' })).toBeVisible();
    await expect(noteField(page)).toBeVisible();
    const cut = `**${API}**`;
    await page.route(cut, (route) => route.abort());
    await noteField(page).fill(text);
    await add(page).click();
    await expect(toast(page, 'Not confirmed')).toContainText(
      'It may have been saved: check before you try again.'
    );
    await expect(toast(page, 'Not saved')).toHaveCount(0);
    await expect(noteField(page)).toHaveValue(text);
    const banner = page.getByRole('main').getByText("BBUI's store has not answered");
    await expect(banner).toBeVisible(NEXT_BOARD);

    await page.unroute(cut);
    await expect(banner).toHaveCount(0, NEXT_BOARD);
    await add(page).click();
    await expect(journalOf(page, host).filter({ hasText: text })).toHaveCount(1);
    await expect(noteField(page)).toHaveValue('');
  });
});

test.describe('an admin', () => {
  test.use({ httpCredentials: ALICE });

  test('removes the text of a note, which leaves the page another user has open', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const host = 'c106';
    const text = `its password is Winter${Date.now()}`;
    await openIssue(host);
    await addNote(host, text);
    const context = await browser.newContext({ httpCredentials: JDOE });
    const other = await context.newPage();
    await other.goto(`operations?issue=${host}`);
    const thread = panel(other).getByRole('list', { name: 'Thread' });
    await expect(thread).toContainText(text, NEXT_BOARD);
    await expect(thread.getByRole('button')).toHaveCount(0);

    await page.goto(`hosts/${host}/journal`);
    const line = journalOf(page, host).filter({ hasText: text });
    await line.getByRole('button', { name: /^More on the note by jdoe, / }).click();
    await page.getByRole('menuitem', { name: 'Remove text…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove the text of this note' });
    await expect(dialog).toContainText(text);
    await dialog.getByRole('textbox', { name: /^Reason/ }).fill('it held a password');
    await dialog.getByRole('button', { name: 'Remove text' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(toast(page, 'Text removed')).toBeVisible();
    await expect(page.getByText(text)).toHaveCount(0);
    const words = /Text removed by alice, .+: it held a password/;
    await expect(journalOf(page, host).filter({ hasText: words })).toContainText('jdoe');

    // Not a reload: the board's next read tells the other page.
    await expect(thread).not.toContainText(text, NEXT_BOARD);
    await expect(thread).toContainText(words);
    await expect(thread).toContainText('Removed the text of a note by jdoe: it held a password');
    await context.close();
  });
});

test.describe('a viewer', () => {
  test.use({ httpCredentials: AKIM });

  test('sees who holds a node, and gets no text', async ({ page }) => {
    test.setTimeout(60_000);
    const host = 'c104';
    const text = `for operators, says the lab test ${Date.now()}`;
    await openIssue(host);
    undo.push(() => release(host));
    await claim(host);
    await addNote(host, text);
    const asked = new Set<string>();
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith(API)) asked.add(`${request.method()} ${pathname.slice(API.length)}`);
    });
    const board = page.waitForResponse((r) => r.url().includes(`${API}board?`));

    await page.goto(`operations?q=${host}`);
    const { last_updates: updates } = (await (await board).json()) as BbuiBoard;
    expect(updates.find(({ hosts }) => hosts === host)).toMatchObject({ kind: 'note', text: null });
    await expect(await cell(page, 'Who')).toHaveText(/jdoe$/, NEXT_BOARD);
    await expect(await cell(page, 'Last update')).toHaveText(/ago: note by jdoe$/);
    await expect(page.getByRole('button', { name: `Reassign… ${host}` })).toBeDisabled();
    await rows(page).click();
    await expect(panel(page)).toContainText(`${host} assigned to jdoe`);
    await expect(panel(page).getByRole('heading', { name: 'Nodes' })).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Thread' })).toHaveCount(0);

    await page.goto('operations?tab=journal');
    await expect(page.getByText('The journal is locked')).toBeVisible();
    await expect(page.getByText(text)).toHaveCount(0);
    // The board has been read again since: whatever the pages ask would have gone out.
    await page.waitForResponse((r) => r.url().includes(`${API}board?`));
    expect([...asked].sort()).toEqual(['GET board', 'GET me']);
  });
});
