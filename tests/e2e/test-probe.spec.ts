// One probe of the pack, run once: on a host from its page, and on a few hosts before it is added. It
// leaves nothing behind. What the panels say is in the unit tests.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { openAtSize, scrollWidths, switchRole } from './helpers';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const MOUNT = '/scratch 10.20.5.1@o2ib:/scratch';

const button = (page: Page) => page.getByRole('button', { name: 'Test a probe' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Test a probe on c017' });
const addPanel = (page: Page) => page.getByRole('dialog', { name: 'Add a probe' });
const results = (page: Page) => addPanel(page).getByRole('table', { name: 'Results' });
const verdict = (page: Page) => addPanel(page).getByText(/^1 of 4 fails\. .* would stop c003 and/);

async function openTest(page: Page) {
  await page.goto('/hosts/c017/probes');
  await button(page).click();
  await expect(panel(page)).toBeVisible();
}

/** The mount probe on every compute node, tried on the four that the panel names: c003 fails it. */
async function tryMount(page: Page) {
  await addPanel(page).getByRole('combobox', { name: 'Probe' }).fill('Filesystem mounted');
  await addPanel(page).getByRole('option', { name: 'Filesystem mounted' }).click();
  await addPanel(page).getByRole('textbox', { name: 'Arguments' }).fill(MOUNT);
  const groups = addPanel(page).getByRole('combobox', { name: 'Groups' });
  await groups.fill('fn_compute');
  await groups.press('Enter');
  // The list of the groups stays open until the focus leaves it, over the buttons on a phone.
  await addPanel(page)
    .getByRole('textbox', { name: /^On these hosts/ })
    .focus();
  await addPanel(page).getByRole('button', { name: 'Try it' }).click();
  await expect(verdict(page)).toBeVisible();
}

/** What axe finds once the panel's colors stand still: its fields and its badges fade to theirs. */
async function violations(page: Page) {
  const moving = () =>
    page.getByRole('dialog').evaluate((el) => el.getAnimations({ subtree: true }).length);
  await expect.poll(moving).toBe(0);
  return axeViolations(page);
}

// A color or a place read in the middle of a transition is neither the one before nor the one after.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('runs a probe on a host with the keyboard, and gives the focus back', async ({ page }) => {
  await page.goto('/hosts/c017/probes');
  await expect(button(page)).toBeEnabled();
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Run', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('status')).toContainText('exit code 2, in 0.6 s');
  await expect(panel(page).getByRole('group', { name: 'Output' })).toContainText('CRITICAL');
  // The name changes on the button that has the focus.
  await expect(panel(page).getByRole('button', { name: 'Run again' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
});

test('goes on to the panel that adds the probe', async ({ page }) => {
  await openTest(page);
  await panel(page).getByRole('textbox', { name: 'Arguments' }).fill('err');
  await panel(page).getByRole('button', { name: 'Add it to a group…' }).click();
  await expect(addPanel(page).getByRole('textbox', { name: 'Arguments' })).toHaveValue('err');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(addPanel(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
});

test('a probe that fails in a trial leaves nothing on its host', async ({ page }) => {
  await page.goto('/hosts?tab=groups');
  await page.getByRole('button', { name: 'Add a probe' }).click();
  await tryMount(page);
  await expect(results(page).getByRole('row', { name: /c003 Critical/ })).toBeVisible();
  await addPanel(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(addPanel(page)).toBeHidden();

  // Neither the watch list nor the list of what came names it.
  await expect(page.getByRole('navigation').getByText('c003')).toHaveCount(0);
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).not.toContainText('c003');
  await page.keyboard.press('Escape');

  // Through the palette: a reload would make another cluster.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('c003');
  await page.getByRole('option', { name: /^c003/ }).first().click();
  await expect(page).toHaveURL(/\/hosts\/c003/);
  await page.getByRole('link', { name: /^Probes/ }).click();
  await expect(page.getByRole('region', { name: 'Probes', exact: true })).toContainText(
    'All passed'
  );
  await page.getByRole('link', { name: /^Journal/ }).click();
  await expect(page.getByRole('list', { name: 'Journal of c003' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('ssh_check_fs_mount');
});

test('is not on a host for a viewer, who has no host page', async ({ page }) => {
  await page.goto('/hosts/c017/probes');
  await expect(button(page)).toBeVisible();
  await switchRole(page, 'Viewer');
  await expect(page.getByText('Host pages need the operator level')).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

for (const size of ['Small', 'Large'] as const) {
  test(`tries a probe on the ${size.toLowerCase()} cluster`, async ({ page }) => {
    await openAtSize(page, size, '/hosts?tab=groups');
    await page.getByRole('button', { name: 'Add a probe' }).click();
    await tryMountAnywhere(page);
  });
}

/** Whatever the names of the hosts: the four that the panel took have a result each. */
async function tryMountAnywhere(page: Page) {
  await addPanel(page).getByRole('combobox', { name: 'Probe' }).fill('Filesystem usage');
  await addPanel(page).getByRole('option', { name: 'Filesystem usage' }).click();
  await addPanel(page).getByRole('textbox', { name: 'Arguments' }).fill('/ 90');
  const groups = addPanel(page).getByRole('combobox', { name: 'Groups' });
  await groups.fill('fn_compute');
  await groups.press('Enter');
  // The list of the groups stays open until the focus leaves it, over the buttons on a phone.
  await addPanel(page)
    .getByRole('textbox', { name: /^On these hosts/ })
    .focus();
  await addPanel(page).getByRole('button', { name: 'Try it' }).click();
  await expect(addPanel(page).getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(results(page).getByText('Running')).toHaveCount(0);
  await expect(results(page).getByRole('row')).toHaveCount(5);
}

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('the button fits', async ({ page }) => {
      await page.goto('/hosts/c017/probes');
      await button(page).scrollIntoViewIfNeeded();
      await expect(button(page)).toBeInViewport({ ratio: 1 });
      expect(await scrollWidths(page, viewport.width)).toEqual([]);
    });

    for (const theme of ['deep-blue', 'light']) {
      test(`axe finds nothing on both panels in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await openTest(page);
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        await panel(page).getByRole('button', { name: 'Run', exact: true }).click();
        await expect(panel(page).getByText('Critical', { exact: true })).toBeVisible();
        expect(await violations(page)).toEqual([]);
        await page.setViewportSize(viewport);
        await page.goto('/hosts?tab=groups');
        await page.getByRole('button', { name: 'Add a probe' }).click();
        await tryMount(page);
        expect(await violations(page)).toEqual([]);
        expect(await scrollWidths(page, viewport.width)).toEqual([]);
      });
    }
  });
}
