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

/** How far the text of a box goes past its padding, in px: 0 when it stays inside. */
const overrun = (box: Locator) =>
  box.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    const { right } = el.getBoundingClientRect();
    const end = right - parseFloat(getComputedStyle(el).paddingRight);
    return Math.max(0, ...[...text.getClientRects()].map((r) => Math.round(r.right - end)));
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

for (const size of [DESKTOP, PHONE]) {
  test.describe(`147 nodes that do not fold, at ${size.width} px`, () => {
    /** The notice with this text, once it stands still: small, and inside the page. */
    async function expectSmall(page: Page, text: RegExp) {
      const notice = page.locator('[data-sonner-toast]').filter({ hasText: text });
      await expect(notice).toBeVisible();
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

    test('the notices of an action, as it starts and as it ends, stay small', async ({ page }) => {
      await openOnMany(page, size, /^Start maintenance…/);
      const dialog = page.getByRole('dialog', { name: /^Start maintenance on \d+ nodes$/ });
      const count = /\d+/.exec((await dialog.getByRole('heading').first().textContent())!)![0];
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: `Type ${count} to confirm` }).fill(count);
      await dialog.getByRole('button', { name: `Start maintenance on ${count} nodes` }).click();
      await expectSmall(
        page,
        new RegExp(`Start maintenance on ${count} nodes.*and \\d+ more.*started`)
      );
      await expectSmall(page, /Supervision: Start maintenance done.*and \d+ more, job/);
    });

    test('an action names them whole, in its dialog, before and after', async ({ page }) => {
      await openOnMany(page, size, /^Start maintenance…/);
      const dialog = page.getByRole('dialog', { name: /^Start maintenance on \d+ nodes/ });
      const set = dialog.getByRole('paragraph').filter({ hasText: /^c\[001,003,.*,293\]/ });
      await expect(set).toBeVisible();
      expect(await overrun(set)).toBe(0);
      const count = /\d+/.exec((await dialog.getByRole('heading').first().textContent())!)![0];
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: `Type ${count} to confirm` }).fill(count);
      await dialog.getByRole('button', { name: `Start maintenance on ${count} nodes` }).click();
      const journal = dialog.getByText(/^Journal:/);
      await expect(journal).toContainText(/ c\[001,003,.*,293\], "fan swap"$/);
      expect(await overrun(journal)).toBe(0);
    });

    test('what a silence did names them whole, in its box', async ({ page }) => {
      await openOnMany(page, size, /^Silence…/);
      const dialog = page.getByRole('dialog', { name: /^Silence/ });
      await dialog.getByText(/^Every alert of these nodes/).click();
      await dialog.getByRole('textbox', { name: /^Comment/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: 'Type 147 to confirm' }).fill('147');
      await dialog.getByRole('button', { name: 'Create silence' }).click();
      const journal = dialog.getByText(/^Journal:/);
      await expect(journal).toContainText(`every alert of ${MANY}`);
      expect(await overrun(journal)).toBe(0);
    });

    test('the dialog that removes the text of a note names them whole, in its box', async ({
      page,
    }) => {
      await openOnMany(page, DESKTOP, /^Add note…/);
      const add = page.getByRole('dialog', { name: 'Add a note to 147 nodes' });
      await add.getByRole('textbox', { name: /^Note/ }).fill('fan swap');
      await add.getByRole('button', { name: 'Add note' }).click();
      await expect(add).toHaveCount(0);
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

test('on a phone, a plan on nodes that do not fold stays in its card, for a viewer too', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/operations?tab=planned');
  await page.getByRole('button', { name: 'Plan a maintenance' }).click();
  const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
  await dialog.getByLabel('Nodes').fill(FEWER);
  await dialog.getByLabel(/^Reason/).fill('fan swap');
  await dialog.getByRole('button', { name: 'Plan maintenance' }).click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize(PHONE);
  const plan = page
    .getByRole('list', { name: 'Next 7 days' })
    .getByRole('listitem')
    .filter({ hasText: FEWER });
  await expect(plan).toContainText('fan swap');
  expect(await overrun(plan)).toBe(0);
  // A viewer gets no reason: the set is in the plan's name.
  await switchRole(page, 'Viewer');
  await expect(plan.getByRole('button')).toHaveText(`Maintenance on ${FEWER}`);
  expect(await overrun(plan)).toBe(0);
});

/** `overrun` of the card were its oldest issue on one host with a long name, which the demo has not. */
async function overrunOfLongName(card: Locator) {
  const line = card.getByText(/oldest/);
  await line.evaluate((el) => {
    el.textContent = `1 node, oldest 3 h (${'compute-gpu-island2-rack014-'.repeat(3)}node0031)`;
  });
  return overrun(card);
}

for (const size of [DESKTOP, PHONE]) {
  test(`the oldest issue, on 24 nodes that do not fold, stays in its card at ${size.width} px`, async ({
    page,
  }) => {
    // Seven actions and four pages: over 10 s on a loaded machine.
    test.setTimeout(60_000);
    await page.setViewportSize(DESKTOP);
    await page.goto('/slurm');
    await page.getByLabel('Nodes').fill(FEWER);
    await page.getByLabel('Reason').fill('disk swap');
    await page.getByRole('button', { name: 'Drain', exact: true }).click();
    await openPage(page, 'Operations');
    const items = page.getByRole('table', { name: 'Items' });
    const drained = items.getByRole('link', { name: FEWER, exact: true });
    await expect(drained).toBeVisible();
    // The other issues are older: once taken, they leave Detected to this one.
    for (const node of ['c330', 'io07', 'c145', 'svc4', 'login3']) {
      await items.getByRole('button', { name: `Take it ${node}`, exact: true }).click();
      await expect(items.getByRole('button', { name: `Take it ${node}` })).toHaveCount(0);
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
    const tile = page
      .locator('a')
      .filter({ has: page.getByText('Issues, nobody on it', { exact: true }) });
    await expect(tile).toContainText(/oldest .+ \(24 nodes\)$/);
    expect(await overrun(tile)).toBe(0);
    expect(await overrunOfLongName(tile)).toBe(0);

    // The tile leads to the whole set, by keyboard: the row, then the nodes it lists.
    await page.setViewportSize(DESKTOP);
    await tile.press('Enter');
    await expect(page).toHaveURL(/stage=detected/);
    await drained.press('Enter');
    await expect(page).toHaveURL(/\/hosts\?nodes=/);
    await expect(page.getByRole('textbox', { name: 'Nodes' })).toHaveValue(FEWER);
  });
}
