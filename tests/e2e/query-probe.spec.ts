// "Add a probe" on a Prometheus query, in a browser: the keyboard, a Prometheus that is stopped, and
// a trial that leaves no trace. What the panel says is in the unit tests.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { scrollWidths } from './helpers';

const SETTLED = { timeout: 15_000 };
const panel = (page: Page) => page.getByRole('dialog', { name: 'Add a probe' });
const field = (page: Page, name: string | RegExp) => panel(page).getByRole('textbox', { name });
const copyLines = (page: Page) => panel(page).getByRole('button', { name: 'Copy the lines' });

/** Opens the panel on a query that most of the compute nodes would fail, with the keyboard alone. */
async function typeHighLoad(page: Page) {
  const { keyboard } = page;
  await page.getByRole('button', { name: 'Add a probe…' }).focus();
  await keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  const kind = panel(page).getByRole('radio', { name: 'Probe of the pack' });
  while (!(await kind.evaluate((el) => el === document.activeElement))) await keyboard.press('Tab');
  await keyboard.press('ArrowRight');
  await expect(panel(page).getByRole('radio', { name: 'Prometheus query' })).toBeChecked();
  await keyboard.press('Tab');
  await expect(field(page, 'Name')).toBeFocused();
  await keyboard.type('high_load');
  await keyboard.press('Tab');
  await keyboard.type('node_load1');
  // The two examples are on the way, then the side, which stays "above".
  for (let i = 0; i < 4; i++) await keyboard.press('Tab');
  await expect(field(page, 'Threshold')).toBeFocused();
  await keyboard.type('60');
  for (let i = 0; i < 2; i++) await keyboard.press('Tab');
  await expect(panel(page).getByRole('combobox', { name: 'Groups' })).toBeFocused();
  await keyboard.type('fn_compute');
  await keyboard.press('Enter');
}

const verdict = (page: Page) => panel(page).getByText(/^\d+ of 384 hosts would fail now, and/);

test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('gives the lines once the number that would fail is typed, by the keyboard', async ({
  page,
}) => {
  await page.goto('/hosts?tab=groups');
  await typeHighLoad(page);
  await expect(verdict(page)).toBeVisible(SETTLED);
  await expect(copyLines(page)).toBeDisabled();
  const failing = /^\d+/.exec((await verdict(page).textContent())!)![0];
  const count = field(page, `Type ${failing} to see the lines`);
  const { keyboard } = page;
  for (let i = 0; i < 12 && !(await count.evaluate((el) => el === document.activeElement)); i++) {
    await keyboard.press('Tab');
  }
  await expect(count).toBeFocused();
  await keyboard.type(failing);
  await expect(copyLines(page)).toBeEnabled();
  await expect(panel(page).getByRole('group', { name: 'fn_compute' })).toContainText(
    "'node_load1' above 60"
  );
});

test('leaves no event and no line in the journal', async ({ page }) => {
  await page.goto('/hosts?tab=groups');
  await typeHighLoad(page);
  await expect(panel(page).getByText(/would have failed/)).toBeVisible(SETTLED);
  // The list of the groups is still open: the first press closes it, the next one the panel.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  // Through the menu: a reload would start another cluster.
  const menu = page.locator('aside');
  await menu.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeAttached();
  await expect(page.getByRole('main')).not.toContainText(/high_load|node_load1/);
  await menu.getByRole('link', { name: 'Operations', exact: true }).click();
  await page.getByRole('tab', { name: 'Journal' }).click();
  await page.getByRole('textbox', { name: 'Search the journal' }).fill('load');
  await expect(page.getByRole('table', { name: 'Journal' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/high_load|node_load1/);
});

test('says that Prometheus does not answer, and asks for the number of hosts', async ({ page }) => {
  await page.goto('/hosts?tab=groups&director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Stop Prometheus' }).click();
  await director.getByRole('button', { name: 'Close', exact: true }).click();
  await typeHighLoad(page);
  await expect(panel(page)).toContainText(
    'BBUI could not try this query: Prometheus does not answer.',
    SETTLED
  );
  await field(page, 'Type 384 to see the lines').fill('384');
  await expect(copyLines(page)).toBeEnabled();
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  for (const theme of ['deep-blue', 'light']) {
    test(`axe finds nothing on a red verdict at ${viewport.width} px in the ${theme} theme`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript((theme) => {
        localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
      }, theme);
      await page.goto('/hosts?tab=groups');
      await typeHighLoad(page);
      await expect(panel(page).getByText(/would have failed/)).toBeVisible(SETTLED);
      // All the hosts, in a box that keeps step 4 near: 12 lines at most.
      await panel(page).getByRole('button', { name: 'Show them all' }).click();
      const names = panel(page).getByRole('group', { name: 'Hosts that would fail' });
      expect((await names.boundingBox())!.height).toBeLessThanOrEqual(240);
      const moving = () => panel(page).evaluate((el) => el.getAnimations({ subtree: true }).length);
      await expect.poll(moving).toBe(0);
      expect(await axeViolations(page)).toEqual([]);
      expect(await scrollWidths(page, viewport.width)).toEqual([]);
    });
  }
}
