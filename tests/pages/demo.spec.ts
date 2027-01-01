import { expect, test, type Page } from '@playwright/test';

/** What the browser refuses or does not find: by the content policy, a file, an error of the app. */
function troublesOf(page: Page): string[] {
  const troubles: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') troubles.push(message.text());
  });
  page.on('pageerror', (error) => troubles.push(error.message));
  return troubles;
}

const heading = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'User name' });
const userMenu = (page: Page, user: string) =>
  page.getByRole('button', { name: `User menu for ${user}` });

/** Logs in on the page that the demo online opens on. */
async function logIn(page: Page, user = 'jdoe') {
  await page.getByRole('button', { name: new RegExp(`^${user} `) }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(userMenu(page, user)).toBeVisible();
}

test('the demo opens beside the wiki, under the content policy of the server', async ({ page }) => {
  const troubles = troublesOf(page);
  await page.goto('demo');
  await logIn(page);
  await expect(heading(page, 'Overview')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/bluebanquise-ui/demo/');
  expect(troubles).toEqual([]);

  const refused = page.evaluate(
    () =>
      new Promise((resolve) => {
        document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective));
        fetch('http://127.0.0.2/').catch(() => {});
      })
  );
  expect(await refused).toBe('connect-src');
});

test('an address of the demo asks for the login, then opens its page, and again after a reload', async ({
  page,
}) => {
  const address = /\/bluebanquise-ui\/demo\/hosts\/c017\?director=1#top$/;
  await page.goto('demo/hosts/c017?director=1#top');
  await expect(nameField(page)).toBeVisible();
  await expect(page).toHaveURL(address);
  await logIn(page, 'alice');
  await expect(heading(page, 'c017')).toBeVisible();
  await expect(page).toHaveURL(address);

  await page.reload();
  await expect(userMenu(page, 'alice')).toBeVisible();
  await expect(heading(page, 'c017')).toBeVisible();
  await expect(page).toHaveURL(address);
});

test('Log out comes back to the login page, which a reload keeps', async ({ page }) => {
  await page.goto('demo/hosts/c017');
  await logIn(page);
  await userMenu(page, 'jdoe').click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(nameField(page)).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.reload();
  await expect(nameField(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toMatch(/^\/bluebanquise-ui\/demo\//);
});

// Anyone can write what comes after the #.
for (const hash of [
  '#//example.org/x',
  '#/\\example.org/x',
  '#/https://example.org/x',
  '#javascript:document.title=1',
  '#/javascript:document.title=1',
  '#/../../use/',
]) {
  test(`a link with ${hash} stays in the demo`, async ({ page }) => {
    const troubles = troublesOf(page);
    await page.goto(`demo/${hash}`);
    await logIn(page);
    await expect(page.getByRole('navigation').first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const { origin, pathname } = new URL(page.url());
    expect(origin).toBe('http://127.0.0.1:4173');
    expect(pathname).toMatch(/^\/bluebanquise-ui\/demo\//);
    await expect(page).toHaveTitle(/BlueBanquise UI/);
    expect(troubles).toEqual([]);
  });
}

test('a link to a tool opens nothing', async ({ page, context }) => {
  await page.goto('demo/');
  await logIn(page);
  await page.getByRole('button', { name: 'Grafana' }).click();
  await expect(page.getByText('Would open http://mg1:3000')).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});

test('another address that names nothing gets the 404 of the wiki', async ({ page }) => {
  const answer = await page.goto('nothing/here');
  expect(answer?.status()).toBe(404);
  await expect(heading(page, '404 - Not found')).toBeVisible();
  await expect(page).toHaveURL(/\/bluebanquise-ui\/nothing\/here$/);
});
