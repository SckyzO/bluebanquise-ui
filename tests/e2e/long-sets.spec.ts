import { expect, test, type Locator, type Page } from '@playwright/test';
import { switchRole } from './helpers';

// What a long set of nodes that does not fold leaves of the page: the note dialog, the notices,
// an action or a silence before and after, the dialog that removes a text, the search, and the cards
// that name the oldest issue or a plan.
// Every other node of 293: 147, whose folded set has 590 characters.
const ODD = Array.from({ length: 147 }, (_, i) => String(2 * i + 1).padStart(3, '0'));
const MANY = `c[${ODD.join(',')}]`;
// 24 nodes that do not fold either, for one issue or one plan.
const FEWER = `c[${Array.from({ length: 24 }, (_, i) => 151 + 2 * i).join(',')}]`;
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** How far the text of a box that shows goes past its padding, in px: 0 when it stays inside. */
const overrun = (box: Locator) =>
  box.evaluate((el) => {
    const { right } = el.getBoundingClientRect();
    const end = right - parseFloat(getComputedStyle(el).paddingRight);
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let past = 0;
    while (texts.nextNode()) {
      // A text for a screen reader alone is clipped, whatever its width.
      if (texts.currentNode.parentElement!.closest('.sr-only')) continue;
      const text = document.createRange();
      text.selectNode(texts.currentNode);
      for (const r of text.getClientRects()) past = Math.max(past, Math.round(r.right - end));
    }
    return past;
  });

/**
 * How far a set cut on its line goes past the cell or the line of the list that holds it, in px: its
 * box, or its text when nothing cuts it. 0 when it stays inside.
 */
const pastItsCell = (set: Locator) =>
  set.evaluate((el) => {
    const cell = el.closest('td, li')!;
    const end =
      cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingRight);
    const past = Math.round(el.getBoundingClientRect().right - end);
    return Math.max(0, past, cell.scrollWidth - cell.clientWidth);
  });

/** Goes to a page from the sidebar: a load would build the world again. */
const openPage = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name, exact: true })
    .click();

/** Opens `item` of the Actions menu of Hosts on the 147 nodes, at `size`. */
async function openOnMany(page: Page, size: { width: number; height: number }, item: RegExp) {
  // They are ticked in the table: a phone has a box per card, and the selection outlives the change.
  await page.setViewportSize(DESKTOP);
  await page.goto(`/hosts?nodes=${MANY}`);
  await expect(page.getByText('147 of 488 hosts')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
  await page.setViewportSize(size);
  await page.getByRole('button', { name: /^Actions/ }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Adds the note "fan swap" to the 147 nodes, from Hosts at 1440 px. */
async function noteOnMany(page: Page) {
  await openOnMany(page, DESKTOP, /^Add note…/);
  const add = page.getByRole('dialog', { name: 'Add a note to 147 nodes' });
  await add.getByRole('textbox', { name: /^Note/ }).fill('fan swap');
  await add.getByRole('button', { name: 'Add note' }).click();
  await expect(add).toHaveCount(0);
}

for (const size of [DESKTOP, PHONE]) {
  test.describe(`147 nodes that do not fold, at ${size.width} px`, () => {
    /** The notice with this text, once it stands still: small, and inside the page. */
    async function expectSmall(page: Page, text: RegExp, timeout?: number) {
      const notice = page.locator('[data-sonner-toast]').filter({ hasText: text });
      await expect(notice).toBeVisible({ timeout });
      const box = (await notice.boundingBox())!;
      expect(box.height).toBeLessThanOrEqual(140);
      expect(box.width).toBeLessThanOrEqual(size.width);
    }

    test('the note dialog counts them, and keeps its field and its button on screen', async ({
      page,
    }) => {
      await openOnMany(page, size, /^Add note…/);
      const dialog = page.getByRole('dialog', { name: 'Add a note to 147 nodes' });
      const nodes = dialog.getByRole('region', { name: 'Nodes' });
      await expect(nodes).toContainText('c[001,003,005,');
      expect(await nodes.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      // The whole set is there to scroll to, with the keyboard too.
      await expect(nodes).toHaveAttribute('tabindex', '0');
      await expect(dialog.getByRole('textbox', { name: /^Note/ })).toBeInViewport({ ratio: 1 });
      const add = dialog.getByRole('button', { name: 'Add note' });
      await expect(add).toBeInViewport({ ratio: 1 });

      await dialog.getByRole('textbox', { name: /^Note/ }).fill('fan swap');
      await add.click();
      await expectSmall(page, /Note added to 147 nodes \(c\[001,003,005\] and 144 more\)/);
    });

    test('the notice of an action, once its result is closed, stays small', async ({ page }) => {
      test.setTimeout(60_000);
      await openOnMany(page, size, /^Drain…/);
      const dialog = page.getByRole('dialog', { name: /^Drain/ });
      const count = /\d+/.exec((await dialog.getByRole('heading').first().textContent())!)![0];
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: `Type ${count} to confirm` }).fill(count);
      await dialog.getByRole('button', { name: `Drain ${count} nodes` }).click();
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      // Slurm takes 16 nodes every 1.3 s.
      await expectSmall(page, /Slurm: Drain done.*\d+ nodes done: .*and \d+ more, job/, 30_000);
    });

    test('an action names them whole, in its dialog, before and after', async ({ page }) => {
      await openOnMany(page, size, /^Start maintenance…/);
      const dialog = page.getByRole('dialog', { name: /^Start maintenance/ });
      const set = dialog.getByRole('paragraph').filter({ hasText: /^c\[001,003,.*,293\]/ });
      await expect(set).toBeVisible();
      expect(await overrun(set)).toBe(0);
      const count = /\d+/.exec((await dialog.getByRole('heading').first().textContent())!)![0];
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: `Type ${count} to confirm` }).fill(count);
      await dialog.getByRole('button', { name: `Start maintenance on ${count} nodes` }).click();
      await expect(
        dialog.getByRole('heading', { name: `Start maintenance: ${count} of ${count} done` })
      ).toBeVisible();
      await expect(set).toBeVisible();
      expect(await overrun(set)).toBe(0);
      await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({
        ratio: 1,
      });
    });

    test('what a silence did counts them, and fits', async ({ page }) => {
      await openOnMany(page, size, /^Silence…/);
      const dialog = page.getByRole('dialog', { name: /^Silence/ });
      await dialog.getByText(/^Every alert of these nodes/).click();
      await dialog.getByRole('textbox', { name: /^Comment/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: 'Type 147 to confirm' }).fill('147');
      await dialog.getByRole('button', { name: 'Create silence' }).click();
      await expect(dialog.getByText('Comment given: "fan swap"')).toBeVisible();
      await expect(dialog.getByRole('heading').first()).toContainText('147 nodes');
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });

    test('Drain says what it does to them whole, in its box', async ({ page }) => {
      await openOnMany(page, size, /^Drain…/);
      const impact = page.getByRole('dialog').getByRole('list', { name: 'Impact' });
      await expect(impact).toContainText(/c\[001,003,.*\] are idle/);
      expect(await overrun(impact)).toBe(0);
    });

    test('a line of a Journal cuts them, with their count, and leads to them', async ({ page }) => {
      await noteOnMany(page);
      // The Journal of one of them, on its page.
      await page.getByRole('link', { name: 'c001', exact: true }).click();
      await page.setViewportSize(size);
      const said = page
        .getByRole('list', { name: / of c001$/ })
        .getByRole('link', { name: MANY, exact: true });
      await expect(said.locator('xpath=..')).toContainText(`${MANY} (147)`);
      expect(await pastItsCell(said)).toBe(0);
      await said.press('Enter');
      await expect(page.getByText(/^147 of 488 hosts/)).toBeVisible();

      await page.setViewportSize(DESKTOP);
      await openPage(page, 'Operations');
      await page.getByRole('tab', { name: 'Journal' }).click();
      await page.setViewportSize(size);
      const nodes = page.getByRole('link', { name: MANY, exact: true });
      await expect(nodes.locator('xpath=..')).toContainText(`${MANY} (147) fan swap`);
      expect(await pastItsCell(nodes)).toBe(0);
      await nodes.press('Enter');
      await expect(page.getByText(/^147 of 488 hosts/)).toBeVisible();
    });

    test('the dialog that removes the text of a note names them whole, in its box', async ({
      page,
    }) => {
      await noteOnMany(page);
      await switchRole(page, 'Admin');
      await openPage(page, 'Operations');
      await page.getByRole('tab', { name: 'Journal' }).click();
      // The newest first: ours.
      await page
        .getByRole('button', { name: /^More on the note by jdoe, / })
        .first()
        .click();
      await page.getByRole('menuitem', { name: 'Remove text…' }).click();
      await page.setViewportSize(size);
      const dialog = page.getByRole('dialog', { name: 'Remove the text of this note' });
      const about = dialog.getByText(/^jdoe on /);
      await expect(about).toContainText(MANY);
      expect(await overrun(about)).toBe(0);
    });

    test('the search names them whole, above what it can do on them', async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox').fill(MANY);
      const caption = page.getByText(/^147 nodes: /);
      await expect(caption).toContainText(MANY);
      // The list grows with the caption, and would scroll sideways.
      const list = page.getByRole('listbox');
      expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });
  });
}

test('on a phone, a plan counts nodes that do not fold, and stays in its card, for a viewer too', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/operations?tab=planned');
  await page.getByRole('button', { name: 'Plan a maintenance…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
  await dialog.getByLabel('Nodes').fill(FEWER);
  await dialog.getByLabel(/^Reason/).fill('fan swap');
  await dialog.getByRole('button', { name: 'Plan maintenance' }).click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize(PHONE);
  const plan = page
    .getByRole('list', { name: 'Next 7 days' })
    .getByRole('listitem')
    .filter({ hasText: 'fan swap' });
  await expect(plan).toContainText(': 24 nodes, jdoe');
  // The card itself: its lines grow with their text.
  const card = plan.locator('xpath=./*');
  expect(await overrun(card)).toBe(0);
  await plan.getByRole('button').click();
  const panel = page.getByRole('dialog', { name: 'fan swap' });
  const nodes = panel.getByRole('definition').filter({ hasText: /^24 nodes in / });
  await expect(nodes).toBeVisible();
  await expect(nodes.getByTitle(FEWER)).toBeVisible();
  expect(await overrun(nodes)).toBe(0);
  // Its Journal, in cards then in a table.
  const entry = panel.getByRole('link', { name: FEWER }).last();
  await expect(entry.locator('xpath=..')).toContainText(`${FEWER} (24)`);
  expect(await pastItsCell(entry)).toBe(0);
  await page.setViewportSize(DESKTOP);
  await expect(panel.getByRole('columnheader', { name: 'What' })).toBeVisible();
  expect(await pastItsCell(entry)).toBe(0);
  await page.setViewportSize(PHONE);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  // A viewer gets no reason: the set is in the plan's name, which counts most of a long one.
  await switchRole(page, 'Viewer');
  const cut = 'Maintenance on c[151,153,155] and 21 more';
  const named = page.getByRole('list', { name: 'Next 7 days' }).getByRole('listitem');
  const theirs = named.filter({ hasText: cut });
  await expect(theirs).toContainText('24 nodes');
  expect(await overrun(theirs.locator('xpath=./*'))).toBe(0);
  await theirs.getByRole('button').click();
  const whole = page.getByRole('dialog', { name: cut }).getByRole('definition');
  await expect(whole.getByTitle(FEWER)).toHaveText(/^24 nodes in /);
});

/**
 * `overrun` of the card were its oldest issue on one host with a long name, which the demo has not:
 * written and measured in one go, as the card draws itself again.
 */
const overrunOfLongName = (card: Locator) =>
  card.getByText(/oldest/).evaluate((el) => {
    const was = el.textContent;
    el.textContent = `1 node, oldest 3 h (${'compute-gpu-island2-rack014-'.repeat(3)}node0031)`;
    const text = document.createRange();
    text.selectNodeContents(el);
    const card = el.closest('a, button')!;
    const end =
      card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
    const past = [...text.getClientRects()].map((r) => Math.round(r.right - end));
    el.textContent = was;
    return Math.max(0, ...past);
  });

/** How far apart, in pixels, the texts of one line stand: 0 when they share their baseline. */
const unevenness = (line: Locator) =>
  line.evaluate((el) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const bottoms: number[] = [];
    while (texts.nextNode()) {
      if (texts.currentNode.textContent!.trim() === '') continue;
      const text = document.createRange();
      text.selectNodeContents(texts.currentNode);
      bottoms.push(text.getBoundingClientRect().bottom);
    }
    return Math.max(...bottoms) - Math.min(...bottoms);
  });

for (const size of [DESKTOP, PHONE]) {
  test(`the oldest issue, on 24 nodes that do not fold, stays in its card at ${size.width} px`, async ({
    page,
  }) => {
    // Seven actions and four pages: over 10 s on a loaded machine.
    test.setTimeout(60_000);
    await page.setViewportSize(DESKTOP);
    await page.goto('/slurm');
    await page.getByLabel('Nodes').fill(FEWER);
    await page.setViewportSize(size);
    const counted = page.getByText(/^24 nodes: /);
    await expect(counted).toContainText(FEWER);
    expect(await overrun(counted.locator('xpath=..'))).toBe(0);
    await page.setViewportSize(DESKTOP);
    await page.getByLabel('Reason').fill('disk swap');
    await page.getByRole('button', { name: 'Drain', exact: true }).click();
    await openPage(page, 'Operations');
    const items = page.getByRole('table', { name: 'Items' });
    const drained = items.getByRole('link', { name: '24 nodes', exact: true });
    // How many and where, on one line or two, whole in its title and inside its cell.
    const line = items.getByTitle(FEWER, { exact: true });
    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(line).toHaveText('24 nodes in 3 racks');
      expect(await pastItsCell(line), `at ${width} px`).toBe(0);
    }
    // On one line, at 1920 px and on a card, the two halves stand on it.
    expect(await unevenness(line)).toBeLessThan(0.5);
    await page.setViewportSize(PHONE);
    const onCard = page.getByRole('list', { name: 'Items' }).getByTitle(FEWER, { exact: true });
    await expect(onCard).toHaveText('24 nodes in 3 racks');
    expect(await unevenness(onCard)).toBeLessThan(0.5);
    await page.setViewportSize(DESKTOP);
    await expect(drained).toBeVisible();
    // The other issues are older: once taken, they leave Detected to this one.
    for (const node of ['c330', 'io07', 'c145', 'svc4', 'login3']) {
      await items.getByRole('button', { name: `Assign to me ${node}`, exact: true }).click();
      await expect(items.getByRole('button', { name: `Assign to me ${node}` })).toHaveCount(0);
    }

    await page.setViewportSize(size);
    const detected = page
      .getByRole('group', { name: 'Stages' })
      .getByRole('button', { name: /^Detected/ });
    await expect(detected).toContainText(/24 nodes, oldest .+ \(24 nodes\)$/);
    expect(await overrun(detected)).toBe(0);
    expect(await overrunOfLongName(detected)).toBe(0);

    await page.setViewportSize(DESKTOP);
    await openPage(page, 'Overview');
    await page.setViewportSize(size);
    const tile = page.locator('a').filter({ has: page.getByText(/^(Issues|Unassigned issues)$/) });
    // On a phone its line names no node.
    await expect(tile).toContainText(
      size.width < 640 ? /unassigned, / : /24 nodes, oldest .+ \(24 nodes\)/
    );
    expect(await overrun(tile)).toBe(0);
    if (size.width >= 640) expect(await overrunOfLongName(tile)).toBe(0);

    // The tile leads to the whole set, by keyboard: the row, then the nodes it lists.
    await page.setViewportSize(DESKTOP);
    await tile.press('Enter');
    await expect(page).toHaveURL(/stage=detected/);
    // The row's panel lists them all, each ticked.
    await items.getByText(/^Slurm: drained, disk swap/).click();
    await page.setViewportSize(size);
    const issue = page.getByRole('dialog');
    for (const name of ['c151', 'c197']) {
      await expect(issue.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await expect(issue.getByRole('checkbox', { name: /^Select row/, checked: true })).toHaveCount(
      24
    );
    expect(await overrun(issue)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.setViewportSize(DESKTOP);
    await drained.press('Enter');
    await expect(page).toHaveURL(/\/hosts\?nodes=/);
    await expect(page.getByRole('textbox', { name: 'Nodes' })).toHaveValue(FEWER);
  });
}
