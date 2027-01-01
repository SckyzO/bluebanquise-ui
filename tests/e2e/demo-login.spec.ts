import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';

/**
 * Has the page say what the server writes with BBUI_DEMO_LOGIN=yes: the tests run on one server. Once
 * the page is parsed, before its module runs. A page that `route` fulfills would load no script: the
 * browser takes it for one of the internet, which may not reach the private address of the server.
 */
const withLogin = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return;
      document.querySelector<HTMLMetaElement>('meta[name="bbui-demo-login"]')!.content = 'yes';
    });
  });

const nameField = (page: Page) => page.getByRole('textbox', { name: 'User name' });
const passwordField = (page: Page) => page.getByLabel('Password', { exact: true });

async function logIn(page: Page, user: string) {
  await page.getByRole('button', { name: new RegExp(`^${user} `) }).click();
  await page.getByRole('button', { name: 'Log in' }).click();
}
async function logOut(page: Page, user: string) {
  await page.getByRole('button', { name: `User menu for ${user}` }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(nameField(page)).toBeFocused();
}

test('a keyboard alone logs in, after a wrong password, on the page of the address', async ({
  page,
}) => {
  await withLogin(page);
  await page.goto('/hosts/c017');
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type('alice');
  await page.keyboard.press('Tab');
  await page.keyboard.type('nope');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong user name or password.');
  await expect(nameField(page)).toHaveValue('alice');
  await expect(passwordField(page)).toBeFocused();
  await page.keyboard.type('demo');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeFocused();
  await expect(page).toHaveURL(/\/hosts\/c017$/);
});

test('the names take the focus ring of the other buttons', async ({ page }) => {
  await withLogin(page);
  await page.goto('/');
  await expect(nameField(page)).toBeFocused();
  for (let stop = 0; stop < 3; stop++) await page.keyboard.press('Tab');
  const jdoe = page.getByRole('button', { name: /^jdoe / });
  await expect(jdoe).toBeFocused();
  await expect(jdoe).toHaveCSS('outline-style', 'solid');
  await expect(jdoe).toHaveCSS('outline-width', '2px');
});

test('Log out gives the page to the next one, who stays after a reload, in this tab alone', async ({
  page,
}) => {
  await withLogin(page);
  await page.goto('/');
  await logIn(page, 'jdoe');
  await logOut(page, 'jdoe');
  await expect(page.getByRole('navigation')).toHaveCount(0);

  await logIn(page, 'alice');
  const alice = page.getByRole('button', { name: 'User menu for alice' });
  await expect(alice).toBeVisible();
  await page.reload();
  await expect(alice).toBeVisible();

  const other = await page.context().newPage();
  await withLogin(other);
  await other.goto('/');
  await expect(nameField(other)).toBeVisible();
});

test.describe('axe', () => {
  // A color read in the middle of a transition is neither the one before nor the one after.
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['deep-blue', 'light']) {
      test(`finds nothing on the login page at ${viewport.width} px in the ${theme} theme`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await withLogin(page);
        await page.goto('/');
        await expect(nameField(page)).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
        await page.getByRole('button', { name: 'Log in' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        expect(await axeViolations(page)).toEqual([]);
      });
    }
  }
});
