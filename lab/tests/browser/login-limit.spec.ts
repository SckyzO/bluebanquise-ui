import { expect, test, type Page } from '@playwright/test';
import { call } from '../lab';
import { JDOE } from './helpers';

// What a page says while BBUI refuses the logins of its address. The browser asks BBUI itself, with
// an address of these tests alone in X-Forwarded-For, as Apache would give it: refused under the
// runner's own address, every test after this one would be too.

const DIRECT = 'http://bbui:8099';
const SENTENCE = (client: string) =>
  new RegExp(`Too many failed logins from ${client}, try again in \\d+ seconds`);

const HINT = /BBUI tries again by itself at (\d+ \w+ )?\d\d:\d\d\./;

const READS = '**/webui/bbui/{api,relay}/**';
/**
 * Sends what the page asks BBUI from `client`: its reads alone, since a page that comes from another
 * address than its own may not load its scripts.
 */
const from = (page: Page, client: string, path = READS) =>
  page.route(path, (route) => {
    const { pathname, search } = new URL(route.request().url());
    const headers = { ...route.request().headers(), 'x-forwarded-for': client };
    return route.continue({ url: `${DIRECT}${pathname}${search}`, headers });
  });

async function failTen(client: string): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const res = await call(`${DIRECT}/webui/bbui/api/v1/me`, {
      user: 'jdoe',
      password: `wrong ${i}`,
      headers: { 'X-Forwarded-For': client },
    });
    expect(res.status).toBe(401);
  }
}

test.describe('ten failed logins from the address of an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('are said by a page that is open, which keeps the login and stops asking', async ({
    page,
  }) => {
    // Two reads of a source, 15 s apart.
    test.setTimeout(60_000);
    const client = '192.0.2.30';
    await from(page, client);
    await page.goto('');
    await expect(page.getByText('Cluster overview')).toBeVisible();
    await failTen(client);
    const banner = page.getByText(HINT);
    await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(banner).toContainText(`Too many failed logins from ${client}.`);
    await expect(page.getByRole('button', { name: 'jdoe' })).toBeVisible();
    await expect(page.getByText(/Your login is no longer accepted/)).toHaveCount(0);
  });

  test('are said instead of the page, and by one that was starting', async ({ page }) => {
    const client = '192.0.2.31';
    await failTen(client);
    await from(page, client);
    await page.goto('');
    await expect(
      page.getByRole('heading', { name: `Too many failed logins from ${client}.` })
    ).toBeVisible();
    await expect(page.getByText(HINT)).toBeVisible();
    await from(page, client, '**/webui/bbui/');
    expect((await page.goto(''))?.status()).toBe(429);
    await expect(page.getByText(SENTENCE(client))).toBeVisible();
  });
});
