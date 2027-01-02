import { expect, test, type Page } from '@playwright/test';
import { chooseOwnStyle, expectNoSidewaysScroll } from './helpers';

const saved = (page: Page) =>
  page.evaluate(
    () =>
      (JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}').savedFilters ?? []).map(
        (f: { name: string }) => f.name
      ) as string[]
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('bbui.preferences') !== null) return;
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({
        version: 1,
        savedFilters: [
          { id: '1', page: 'alerts', name: 'Disk', search: 'q=disk', createdAt: 1 },
          { id: '2', page: 'alerts', name: 'Critical', search: 'state=firing', createdAt: 2 },
        ],
      })
    );
  });
  await page.goto('/profile?tab=saved-filters');
});

test('Escape after typing a new name keeps the old one, in the browser', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename Disk' }).click();
  const field = page.getByRole('textbox', { name: 'Name of Disk' });
  await field.fill('Full disks');
  await field.press('Escape');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Disk', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename Disk' })).toBeFocused();
  expect(await saved(page)).toEqual(['Disk', 'Critical']);
});

test('Enter saves the new name once, in the browser', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename Disk' }).click();
  const field = page.getByRole('textbox', { name: 'Name of Disk' });
  await field.fill('Full disks');
  await field.press('Enter');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Full disks', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename Full disks' })).toBeFocused();
  expect(await saved(page)).toEqual(['Full disks', 'Critical']);
});

// The runner reaches the dev server over plain HTTP on a container host name, which is not a secure
// context, and notifications exist only in one. Chromium counts `localhost` as secure, so the page
// is opened there, and the name is mapped to the dev server's container.
const server = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost');
test.use({
  baseURL: `http://localhost:${server.port}`,
  launchOptions: { args: [`--host-resolver-rules=MAP localhost ${server.hostname}`] },
});

test('the rack losing power gives one notification, named after the rack, in a hidden tab', async ({
  page,
  context,
}) => {
  // The burst window is 10 s of real time, after the step.
  test.setTimeout(60_000);
  await context.grantPermissions(['notifications'], {
    origin: `http://localhost:${server.port}`,
  });
  await page.addInitScript(() => {
    const made: string[] = [];
    (window as unknown as { __notified: string[] }).__notified = made;
    const Real = window.Notification;
    // The Proxy answers 'granted': the permission prompt and the system's display of the
    // notification are not exercised here, only the `new Notification` call. Profile.test.tsx
    // covers `requestPermission`.
    // A Proxy rather than a subclass, which would break the static `permission`. Headless Chromium
    // reads that as 'denied' even once granted (`permissions.query` says granted), so it is
    // answered here.
    window.Notification = new Proxy(Real, {
      construct(target, args: [string, NotificationOptions?]) {
        made.push(args[0]);
        return Reflect.construct(target, args);
      },
      get: (target, key) =>
        key === 'permission' ? 'granted' : (Reflect.get(target, key, target) as unknown),
    });
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
  });

  await page.goto('/profile?tab=preferences');
  await page.getByRole('switch', { name: /^Browser notifications/ }).click();
  await expect(page.getByRole('switch', { name: /^Browser notifications/ })).toBeChecked();

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'Rack r05 power loss' }).click();
  // Only the first step: "Rack r05 (c[129-160]) loses power".
  const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  await page.getByRole('button', { name: /^(Start|Next step)$/ }).click();
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');

  // 32 alerts of one rack: one notification, whose title is exactly this.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __notified: string[] }).__notified), {
      timeout: 20_000,
    })
    .toEqual(['32 alerts on rack r05']);
});

test('Open Customize opens the drawer', async ({ page }) => {
  await page.goto('/profile?tab=appearance');
  await page.getByRole('button', { name: 'Open Customize' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Accent color')).toBeVisible();
});

// A 2 x 2 PNG, red, small enough to sit in the test.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==',
  'base64'
);

/** The address of a photo, which the portraits of the demo do not have. */
const PHOTO = /^data:image\/(?!svg)/;

test('a photo uploaded in Account shows in the user menu after a reload', async ({ page }) => {
  await page.goto('/profile?tab=account');
  const photo = page.getByRole('button', { name: 'jdoe' }).locator('img');
  // The portrait of the demo, which the photo takes the place of.
  await expect(photo).toHaveAttribute('src', /^data:image\/svg/);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'me.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(photo).toHaveAttribute('src', PHOTO);
  await page.reload();
  await expect(page.getByRole('button', { name: 'jdoe' }).locator('img')).toHaveAttribute(
    'src',
    PHOTO
  );
});

test('Rename a saved filter, and the palette finds it by its new name', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename Disk' }).click();
  const field = page.getByRole('textbox', { name: 'Name of Disk' });
  await field.fill('Full disks');
  await field.press('Enter');
  await expect(page.getByRole('button', { name: 'Rename Full disks' })).toBeVisible();

  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  const palette = dialog.getByRole('combobox');
  await expect(palette).toBeVisible();
  await palette.fill('Full disks');
  await expect(dialog.getByRole('option', { name: /Full disks/ })).toBeVisible();
  // The old name finds the new one, and only that: the list has settled on it before the absence is read.
  await palette.fill('Disk');
  await expect(dialog.getByRole('option', { name: /Full disks/ })).toBeVisible();
  await expect(dialog.getByRole('option', { name: /^Disk\b/ })).toHaveCount(0);
});

/** The bar at the bottom of the page. */
const unsaved = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });

test('a personal style shows after a reload, and a fresh browser context still has the site style', async ({
  page,
  browser,
}) => {
  await page.goto('/profile?tab=node-map');
  await chooseOwnStyle(page);
  await page
    .getByRole('radiogroup', { name: 'Preset' })
    .getByRole('radio', { name: /Shapes only/ })
    .click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(unsaved(page)).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('radio', { name: /^My own style/ })).toBeChecked();
  await expect(
    page.getByRole('radiogroup', { name: 'Preset' }).getByRole('radio', { name: /Shapes only/ })
  ).toBeChecked();

  // Another browser has its own storage: the site style, with no own style.
  const fresh = await browser.newContext();
  try {
    const other = await fresh.newPage();
    await other.goto('/profile?tab=node-map');
    await expect(other.getByRole('radio', { name: /^Site style/ })).toBeChecked();
    await expect(other.getByRole('radiogroup', { name: 'Preset' })).toHaveCount(0);
  } finally {
    await fresh.close();
  }
});

test('leaving Profile with an unsaved own style asks first, and a tab switch does not', async ({
  page,
}) => {
  await page.goto('/profile?tab=node-map');
  await chooseOwnStyle(page);
  await page
    .getByRole('radiogroup', { name: 'Preset' })
    .getByRole('radio', { name: /High contrast/ })
    .click();
  await expect(unsaved(page)).toBeVisible();

  // A tab switch asks nothing, and the draft is still there when coming back.
  await page.getByRole('tab', { name: 'Account' }).click();
  await expect(page).toHaveURL(/tab=account/);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole('tab', { name: /^Node map/ }).click();
  await expect(unsaved(page)).toBeVisible();

  await page.getByRole('link', { name: 'Alerts' }).first().click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(unsaved(page)).toBeVisible();

  await page.getByRole('link', { name: 'Alerts' }).first().click();
  await page
    .getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    .getByRole('button', { name: 'Discard' })
    .click();
  await expect(page).toHaveURL(/\/alerts/);
});

test('the save bar that changes its height leaves the page where it is, with the focus on its button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 844 });
  await page.goto('/profile?tab=node-map');
  await expect(page.getByRole('radio', { name: /^Site style/ })).toBeChecked();
  await page.keyboard.press('Shift+D');
  const collapse = page.getByRole('button', { name: 'Collapse the Director' });
  await expect(collapse).toBeVisible();
  await chooseOwnStyle(page);
  const title = page.getByRole('heading', { name: 'Profile', level: 1 });
  const at = async () => (await title.boundingBox())!.y;
  await unsaved(page).getByRole('button', { name: 'Discard' }).focus();
  const before = await at();
  const top = async () => (await unsaved(page).boundingBox())!.y;
  const low = await top();
  // The bar goes above the pill of the Director.
  await collapse.click();
  await expect.poll(top).toBeLessThan(low);
  // Two frames: the bar has measured itself again.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
  expect(await at()).toBe(before);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the own style editor does not scroll sideways at 390 px with a picker open', async ({
    page,
  }) => {
    await page.goto('/profile?tab=node-map');
    await chooseOwnStyle(page);
    // Slurm is the layer the editor opens on.
    const section = page.getByRole('region', { name: 'Node map style' });
    await section.getByRole('button', { name: /^Mixed\b/ }).click();
    const fill = page.getByRole('radiogroup', { name: 'Fill' });
    await expect(fill).toBeVisible();
    await expectNoSidewaysScroll(section, page.getByRole('dialog').filter({ has: fill }));
  });
});
