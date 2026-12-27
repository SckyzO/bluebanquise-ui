import { expect, test } from '@playwright/test';
import { HTTP } from '../lab';
import { JDOE } from './helpers';

// Log out, with the login that the browser keeps by itself: `httpCredentials` would give it again at
// each 401.

const SLURM = `${HTTP}/webui/slurm/api/summary`;

test('Log out has the browser forget the login, for BBUI and for the packs', async ({ page }) => {
  const { username, password } = JDOE;
  await page.goto(`${HTTP.replace('://', `://${username}:${password}@`)}/webui/bbui/`);
  // Without the login in the address: from there on, the browser gives the one it keeps.
  await page.goto(`${HTTP}/webui/bbui/hosts`);
  await expect(page.getByText(/^488 hosts, /)).toBeVisible();
  expect((await page.goto(SLURM))?.status()).toBe(200);
  await page.goto(`${HTTP}/webui/bbui/hosts`);
  await expect(page.getByText(/^488 hosts, /)).toBeVisible();

  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'You are logged out' })).toBeFocused();
  await expect(page).toHaveTitle('Logged out');
  await expect(page.getByRole('navigation')).toHaveCount(0);

  // "Log in" loads the page where the reader was, and the server asks for a login.
  const asked = page.waitForResponse(`${HTTP}/webui/bbui/hosts`);
  await page.getByRole('button', { name: 'Log in' }).click();
  expect((await asked).status()).toBe(401);
  expect((await page.goto(SLURM))?.status()).toBe(401);
});
