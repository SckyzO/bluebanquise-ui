// "Add a probe", from its two buttons to the clipboard. What the panel says is in the unit tests.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { boxes, scrollWidths, switchRole } from './helpers';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const MOUNT = '/scratch 10.20.5.1@o2ib:/scratch';

const button = (page: Page) => page.getByRole('button', { name: 'Add a probe' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Add a probe' });
const copyLines = (page: Page) => panel(page).getByRole('button', { name: 'Copy the lines' });
const copyBlock = (page: Page) => panel(page).getByRole('button', { name: 'Copy the whole block' });

async function open(page: Page, url: string) {
  await page.goto(url);
  await button(page).click();
  await expect(panel(page)).toBeVisible();
}

/** The probe by its label, as a reader picks it, and its arguments. */
async function fillProbe(page: Page, label: string, args: string) {
  await panel(page).getByRole('combobox', { name: 'Probe' }).fill(label);
  await panel(page).getByRole('option', { name: label }).click();
  await panel(page).getByRole('textbox', { name: 'Arguments' }).fill(args);
}

/** A probe on every compute node, whose number is asked before the lines. */
async function mountOnCompute(page: Page) {
  await open(page, '/hosts?tab=groups');
  await fillProbe(page, 'Filesystem mounted', MOUNT);
  const groups = panel(page).getByRole('combobox', { name: 'Groups' });
  await groups.fill('fn_compute');
  await groups.press('Enter');
}

/**
 * Waits for the clipboard to hold `text`, as pasted in a page of its own. The tests reach the app
 * over plain http, as many a site does: the browser gives such a page no `navigator.clipboard`, to
 * write nor to read.
 */
async function expectCopied(page: Page, text: string) {
  const reader = await page.context().newPage();
  await reader.setContent('<textarea></textarea>');
  const area = reader.getByRole('textbox');
  await expect(async () => {
    await area.fill('');
    await area.press('ControlOrMeta+v');
    expect(await area.inputValue()).toBe(text);
  }).toPass({ timeout: 5_000 });
  await reader.close();
  await page.bringToFront();
}

/** What axe finds once the panel's colors stand still: its fields and its switch fade to theirs. */
async function violations(page: Page) {
  const moving = () => panel(page).evaluate((el) => el.getAnimations({ subtree: true }).length);
  await expect.poll(moving).toBe(0);
  return axeViolations(page);
}

// A color or a place read in the middle of a transition is neither the one before nor the one after.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('gives the lines for a group once its number is typed, and copies them', async ({ page }) => {
  await mountOnCompute(page);
  await expect(copyLines(page)).toBeDisabled();
  await expect(copyBlock(page)).toBeDisabled();
  await panel(page).getByRole('textbox', { name: 'Type 384 to see the lines' }).fill('384');
  await copyLines(page).click();
  await expectCopied(page, `      ssh_check_fs_mount: "${MOUNT}"\n`);
  await copyBlock(page).click();
  await expectCopied(
    page,
    'bluebanquise_supervision_checks:\n' +
      '  fn_compute:\n' +
      '    probes:\n' +
      `      ssh_check_fs_mount: "${MOUNT}"\n`
  );
});

test('opens on the host of the page, and copies its group and its lines', async ({ page }) => {
  await open(page, '/hosts/io07/probes');
  await expect(panel(page).getByRole('radio', { name: 'Some hosts' })).toBeChecked();
  await expect(panel(page).getByRole('textbox', { name: 'Hosts' })).toHaveValue('io07');
  await fillProbe(page, 'Filesystem usage', '/ 95');
  await panel(page)
    .getByRole('group', { name: 'cluster/groups/probes_ssh_check_fs_usage' })
    .getByRole('button', { name: 'Copy' })
    .click();
  await expectCopied(page, '[probes_ssh_check_fs_usage]\nio07\n');
  await copyLines(page).click();
  await expectCopied(
    page,
    '  probes_ssh_check_fs_usage:\n    probes:\n      ssh_check_fs_usage: "/ 95"\n'
  );
});

for (const url of ['/hosts?tab=groups', '/hosts/io07/probes']) {
  test(`gives the focus back to its button on ${url}, on Close and on Escape`, async ({ page }) => {
    await open(page, url);
    await panel(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(panel(page)).toBeHidden();
    await expect(button(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(button(page)).toBeFocused();
  });
}

test('is not on Hosts for a viewer', async ({ page }) => {
  await page.goto('/hosts?tab=groups');
  await expect(button(page)).toBeVisible();
  await switchRole(page, 'Viewer');
  await expect(page.getByText(/Host pages need the operator level/)).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test('is not on a host for a viewer, who has no host page', async ({ page }) => {
  await page.goto('/hosts/io07/probes');
  await expect(button(page)).toBeVisible();
  await switchRole(page, 'Viewer');
  await expect(page.getByText('Host pages need the operator level')).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test('keeps the page, and says why, when the panel cannot be loaded', async ({ page }) => {
  await page.route(/\/AddProbePanel[^/]*$/, (route) => route.abort());
  await open(page, '/hosts?tab=groups');
  await expect(panel(page)).toHaveAccessibleDescription(/^BBUI could not load this panel\./);
  await panel(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Hosts', level: 1 })).toBeVisible();
});

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('a copy moves neither of the two copy buttons', async ({ page }) => {
      await mountOnCompute(page);
      await panel(page).getByRole('textbox', { name: 'Type 384 to see the lines' }).fill('384');
      await expect(copyLines(page)).toBeEnabled();
      // By their place: the name of the one that copied is "Copied" for a moment.
      const footer = panel(page).getByRole('button', { name: /^(Copy the .*|Copied)$/ });
      await expect(footer).toHaveCount(2);
      const [block, lines] = [footer.nth(0), footer.nth(1)];
      const before = await boxes(page, block, lines);
      for (const one of [lines, block]) {
        await one.click();
        await expect(one).toHaveAccessibleName('Copied');
        expect(await boxes(page, block, lines)).toEqual(before);
      }
    });

    for (const url of ['/hosts?tab=groups', '/hosts/c017/probes']) {
      test(`the button fits on ${url}`, async ({ page }) => {
        await page.goto(url);
        await button(page).scrollIntoViewIfNeeded();
        await expect(button(page)).toBeInViewport({ ratio: 1 });
        expect(await scrollWidths(page, viewport.width)).toEqual([]);
      });
    }

    for (const theme of ['deep-blue', 'light']) {
      test(`axe finds nothing on the panel in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await open(page, '/hosts?tab=groups');
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await violations(page)).toEqual([]);
        await page.goto('/hosts/io07/probes');
        await button(page).click();
        await fillProbe(page, 'Filesystem usage', '/ 95');
        await expect(copyLines(page)).toBeEnabled();
        expect(await violations(page)).toEqual([]);
      });
    }
  });
}
