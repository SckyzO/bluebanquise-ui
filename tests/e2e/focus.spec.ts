import { expect, test } from '@playwright/test';
import { boxes, openAtSize } from './helpers';

// What the unit tests cannot say: where the focus goes in a real browser, whose dialog trap and
// blur events differ from jsdom's.

test('the palette gives the focus back to what had it, on Escape', async ({ page }) => {
  await page.goto('/alerts');
  const save = page.getByRole('button', { name: 'Save filter' });
  await save.focus();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox')).toBeVisible();
  // A dialog hooks up its Escape listener a moment after it opens: press until it is heard.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('combobox')).toBeHidden({ timeout: 500 });
  }).toPass();
  await expect(save).toBeFocused();
});

test('the dialogs of the Actions menu open on their field, and one Escape gives the focus back to the Actions button', async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  const actions = page.getByRole('button', { name: /^Actions/ });
  // The trigger's tooltip, drawn transparent while it is shut.
  const tooltip = page
    .locator('[role="tooltip"]')
    .filter({ hasText: /^Alertmanager, Supervision, Slurm/ });
  const dialog = page.getByRole('dialog');
  // The tooltip stays shut over the dialog, so a single Escape closes the dialog.
  const escape = async (field: RegExp) => {
    await expect(dialog.getByLabel(field)).toBeFocused();
    await expect(tooltip).toHaveClass(/\bopacity-0\b/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(actions).toBeFocused();
  };
  // The note's dialog, the silence dialog on its comment, then the shared action dialog: Resume
  // asks a reason too.
  for (const [item, field] of [
    [/^Add note…/, /^Note/],
    [/^Silence…/, /^Comment/],
    [/^Acknowledge error…/, /^Reason/],
    [/^Resume…/, /^Reason/],
  ] as const) {
    await actions.click();
    await page.getByRole('menuitem', { name: item }).click();
    await escape(field);
  }
  // From the keyboard: Enter opens the menu on its first item, Alertmanager's Silence…, and End
  // reaches Resume….
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: /^Silence…/ })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: /^Resume…/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await escape(/^Reason/);
});

test('the page has one "Skip to content" link, the first tab stop, and it moves the focus to main', async ({
  page,
}) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('Escape pressed once, right after a palette item opens its dialog, closes it', async ({
  page,
}) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('c[001-002]');
  await page.getByRole('option', { name: 'Drain…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Drain/ });
  await expect(dialog).toBeVisible();
  // One press, no retry: the dialog must hear it from the moment it opens.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('the focus stays in the list when silencing takes the focused row out of it', async ({
  page,
}) => {
  await page.goto('/alerts?state=firing');
  await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();
  await page.keyboard.press('j');
  const row = page.locator('[data-alert-fp]').first();
  await expect(row).toBeFocused();
  const fp = await row.getAttribute('data-alert-fp');
  await page.keyboard.press('s');
  // The silenced alert is no longer firing: its row leaves the list, and the focus goes to the
  // group header or to a row, not to <body> (Chromium blurs a removed element: the list must
  // still know where to put the focus back).
  await expect(page.locator(`[data-alert-fp="${fp}"]`)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement?.hasAttribute('data-alert-fp') === true ||
          document.activeElement?.hasAttribute('data-group') === true
      )
    )
    .toBe(true);
});

test('Power reset from the palette and the help give the focus back to the opener', async ({
  page,
}) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  const customize = page.getByRole('button', { name: 'Customize' });
  await customize.focus();
  await page.keyboard.press('Control+k');
  // On two nodes it is the admin's: the operator of every load sees it disabled, with why.
  await page.getByRole('combobox').fill('c[001-002]');
  const onTwo = page.getByRole('option', { name: /^Power reset…/ });
  await expect(onTwo).toHaveAttribute('aria-disabled', 'true');
  await expect(onTwo).toContainText('Admin only on more than one node.');
  // On one node it is the operator's, and opens the action dialog, not an alert.
  await page.getByRole('combobox').fill('c001');
  await page.getByRole('option', { name: 'Power reset…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Power reset c001' });
  // The opener must not take the focus back from the dialog the palette opened.
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(customize).toBeFocused();

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('shortcuts');
  await page.getByRole('option', { name: /Keyboard shortcuts/ }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close keyboard shortcuts' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeHidden();
  await expect(customize).toBeFocused();
});

test('Drain from the palette opens on its field, and a jump to another page puts the focus on its h1', async ({
  page,
}) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  const customize = page.getByRole('button', { name: 'Customize' });
  await customize.focus();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('c[001-002]');
  await page.getByRole('option', { name: 'Drain…' }).click();
  await expect(page.getByRole('dialog', { name: /^Drain/ }).getByLabel(/^Reason/)).toBeFocused();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog', { name: /^Drain/ })).toBeHidden();
  await expect(customize).toBeFocused();

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Hosts');
  await page.getByRole('option', { name: /Hosts/ }).first().click();
  await expect(page).toHaveURL(/\/hosts$/);
  // Cosmos's palette gives the focus back to its opener on every close; the route focus follows.
  await expect(page.getByRole('heading', { name: 'Hosts', level: 1 })).toBeFocused();
});

test("a sidebar link puts the focus on the new page's h1", async ({ page }) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Hosts', exact: true }).first().click();
  await expect(page).toHaveURL(/\/hosts$/);
  await expect(page.getByRole('heading', { name: 'Hosts', level: 1 })).toBeFocused();
});

test('a picked tile has one ring, and only the focus ring while the assigned to keyboard', async ({
  page,
}) => {
  await openAtSize(page, 'Small', '/slurm');
  await page.getByRole('radio', { name: 'Tiles' }).click();
  const tile = page.getByRole('region', { name: 'Nodes', exact: true }).getByRole('button', {
    pressed: false,
  });
  const name = await tile.first().getAttribute('aria-label');
  const picked = page.getByRole('button', { name: name!, exact: true });
  const rings = () =>
    picked.evaluate((el) => {
      const { boxShadow, outlineStyle, outlineWidth } = getComputedStyle(el);
      // Tailwind writes the rings that are not there too, with no color and no size.
      const isDrawn = boxShadow.split(/,(?![^(]*\))/).some((ring) => / 2px(?: inset)?$/.test(ring));
      return { picked: isDrawn, focus: outlineStyle === 'solid' && outlineWidth === '2px' };
    });
  await picked.click();
  await expect(picked).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(rings).toEqual({ picked: true, focus: false });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(picked).toBeFocused();
  await expect.poll(rings).toEqual({ picked: false, focus: true });
});

test('the focus ring of the first name of What happened is whole', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.goto('/');
  const list = page.getByRole('region', { name: 'What happened, scrollable' });
  const first = list.getByRole('link').first();
  await first.focus();
  const [region, link] = await boxes(page, list, first);
  // The ring is 2 px wide, 2 px away: the region cuts what goes past its edge.
  expect(link.y - region.y).toBeGreaterThanOrEqual(4);
});
