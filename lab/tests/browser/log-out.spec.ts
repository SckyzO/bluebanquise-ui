import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from '../../../tests/e2e/axe';
import { HTTP } from '../lab';
import { JDOE } from './helpers';

// Log out, with the login that the browser keeps by itself: `httpCredentials` would give it again at
// each 401.

/** Opens a page of BBUI with a login that the browser then keeps. */
async function logIn(page: Page, path: string) {
  const { username, password } = JDOE;
  await page.goto(`${HTTP.replace('://', `://${username}:${password}@`)}/webui/bbui/`);
  // Without the login in the address: from there on, the browser gives the one it keeps.
  await page.goto(`${HTTP}/webui/bbui/${path}`);
}

async function logOut(page: Page) {
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
}

/** Holds the request of Log out until `answer`, and counts how many were sent. */
async function holdLogOut(page: Page) {
  let asked = 0;
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  // Not from HTTP: the address of this request carries the login `logout`.
  await page.route('**/webui/bbui/', async (route) => {
    asked += 1;
    await held;
    await route.continue();
  });
  return { answer: () => answer(), asked: () => asked };
}

const SLURM = `${HTTP}/webui/slurm/api/summary`;

test('Log out has the browser forget the login, for BBUI and for the packs', async ({ page }) => {
  await logIn(page, 'hosts');
  await expect(page.getByText(/^488 hosts, /)).toBeVisible();
  expect((await page.goto(SLURM))?.status()).toBe(200);
  await page.goto(`${HTTP}/webui/bbui/hosts`);
  await expect(page.getByText(/^488 hosts, /)).toBeVisible();

  await logOut(page);
  await expect(page.getByRole('heading', { name: 'You are logged out' })).toBeFocused();
  await expect(page).toHaveTitle('Logged out');
  await expect(page.getByRole('navigation')).toHaveCount(0);

  // "Log in" loads the page where the reader was, and the server asks for a login.
  const asked = page.waitForResponse(`${HTTP}/webui/bbui/hosts`);
  await page.getByRole('button', { name: 'Log in' }).click();
  expect((await asked).status()).toBe(401);
  expect((await page.goto(SLURM))?.status()).toBe(401);
});

test('Log out says that it is under way until the server answers', async ({ page }) => {
  await logIn(page, 'hosts');
  await expect(page.getByText(/^488 hosts, /)).toBeVisible();
  const request = await holdLogOut(page);

  await logOut(page);
  const line = page.getByRole('status').getByText('Logging out…');
  await expect(line).toBeVisible();
  await logOut(page);
  await expect(line).toBeVisible();
  await expect.poll(request.asked).toBe(1);

  request.answer();
  await expect(page.getByRole('heading', { name: 'You are logged out' })).toBeFocused();
  await expect(line).toHaveCount(0);
  // Again at the end: the poll stops at the first request, before a second could come.
  expect(request.asked()).toBe(1);
});

test.describe('Log out while a note has no answer', () => {
  // As in the scan of the demo's pages: a color in the middle of a transition is no color.
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  for (const theme of ['deep-blue', 'light']) {
    test(`waits, then says so on a page axe finds nothing on, in the ${theme} theme`, async ({
      page,
    }) => {
      await page.addInitScript((theme) => {
        localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
      }, theme);
      // Never answered, and never sent to BBUI.
      await page.route('**/webui/bbui/api/v1/notes', () => {});
      await logIn(page, 'hosts/c106/journal');
      await page.getByRole('textbox', { name: 'Add a note for the team' }).fill('Not kept');
      const sent = page.waitForRequest('**/webui/bbui/api/v1/notes');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await sent;
      // The scan below may take longer than the 5 s that the note has to be answered.
      const request = await holdLogOut(page);

      await logOut(page);
      await expect(page.getByRole('status').getByText('Logging out…')).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
      request.answer();
      await expect(page.getByRole('heading', { name: 'You are logged out' })).toBeFocused({
        timeout: 15_000,
      });
      await expect(
        page.getByText('Your last change may not have been saved. Check it after you log in again.')
      ).toBeVisible();
      await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
      expect(await axeViolations(page)).toEqual([]);
    });
  }
});
