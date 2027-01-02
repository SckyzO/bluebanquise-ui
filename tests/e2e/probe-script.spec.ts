// "Add a probe" for a script of the site, in a browser: the keyboard, what is copied, and axe. What the
// panel says is in the unit tests.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { expectCopied, scrollWidths } from './helpers';

const NAME = 'check_licenses';
const panel = (page: Page) => page.getByRole('dialog', { name: 'Add a probe' });
const name = (page: Page) => panel(page).getByRole('textbox', { name: 'Name' });
const copyScript = (page: Page) => panel(page).getByRole('button', { name: 'Copy the script' });
const command = (page: Page) =>
  panel(page).getByRole('group', { name: 'management host, as root' });

/** Opens the panel on "Your own script", with the keyboard alone. */
async function openScript(page: Page) {
  const { keyboard } = page;
  await page.goto('/hosts?tab=groups');
  await page.getByRole('button', { name: 'Add a probe…' }).focus();
  await keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  const kind = panel(page).getByRole('radio', { name: 'Probe of the pack' });
  for (let i = 0; i < 12 && !(await kind.evaluate((el) => el === document.activeElement)); i++) {
    await keyboard.press('Tab');
  }
  await keyboard.press('ArrowRight');
  await keyboard.press('ArrowRight');
  await expect(panel(page).getByRole('radio', { name: 'Your own script' })).toBeChecked();
}

test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('copies the script and its command, by the keyboard', async ({ page }) => {
  // Wide enough for the whole script: one that scrolls sideways is a stop of its own.
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openScript(page);
  const { keyboard } = page;
  await keyboard.press('Tab');
  await expect(name(page)).toBeFocused();
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type(NAME);
  const script = panel(page).getByRole('group', { name: NAME });
  await keyboard.press('Tab');
  await expect(script.getByRole('button', { name: 'Copy' })).toBeFocused();
  const shown = await script.locator('code').innerText();
  expect(shown).toContain('HOST="$1"');
  await copyScript(page).focus();
  await keyboard.press('Enter');
  await expectCopied(page, `${shown.trimEnd()}\n`);
  await command(page).getByRole('button', { name: 'Copy' }).click();
  await expectCopied(
    page,
    `install -m 755 ${NAME} \\\n  /usr/lib/bluebanquise/bluebanquise-supervision/probes/\n`
  );
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  for (const theme of ['deep-blue', 'light']) {
    test(`axe finds nothing on a script, nor on a name refused, at ${viewport.width} px in the ${theme} theme`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript((theme) => {
        localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
      }, theme);
      await openScript(page);
      const moving = () => panel(page).evaluate((el) => el.getAnimations({ subtree: true }).length);
      for (const typed of [NAME, 'ssh_gather']) {
        await name(page).fill(typed);
        await expect(copyScript(page)).toBeEnabled({ enabled: typed === NAME });
        await expect.poll(moving).toBe(0);
        expect(await axeViolations(page)).toEqual([]);
        expect(await scrollWidths(page, viewport.width)).toEqual([]);
      }
    });
  }
}
