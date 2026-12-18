import { expect, test, type Page } from '@playwright/test';

type Role = 'Viewer' | 'Operator' | 'Admin';

// The role lives in memory and is operator on every load: switch it from the user menu, as a user.
// An open dialog covers the menu (a real user cannot reach it), so the clicks can be dispatched
// to the buttons: that is how the role changes under an open dialog.
async function setRole(page: Page, role: Role, { behindDialog = false } = {}) {
  const trigger = page.getByRole('button', { name: 'jdoe' });
  const item = page.getByRole('menuitem', { name: new RegExp(`^${role}:`) });
  if (behindDialog) {
    await trigger.dispatchEvent('click');
    await item.dispatchEvent('click');
  } else {
    await trigger.click();
    await item.click();
  }
}

const lock = (page: Page, what: string) => page.getByText(`${what} need the operator level`);

test('viewer sees the lock on /hosts/c017, /hosts_oldpage/c017, /slurm and /logs', async ({ page }) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();

  await setRole(page, 'Viewer');
  await expect(lock(page, 'Host pages')).toBeVisible();

  await page.goto('/hosts_oldpage/c017');
  await setRole(page, 'Viewer');
  await expect(lock(page, 'Host pages')).toBeVisible();

  // The sidebar no longer links these pages for a viewer: a direct link still gets the lock.
  // A load resets the role to operator, so the switch comes after each one.
  await page.goto('/slurm');
  await setRole(page, 'Viewer');
  await expect(lock(page, 'Slurm pages')).toBeVisible();

  await page.goto('/logs');
  await setRole(page, 'Viewer');
  await expect(lock(page, 'Logs')).toBeVisible();
});

test('switching to viewer with the Drain dialog open closes it and sends nothing', async ({
  page,
}) => {
  await page.goto('/hosts/c001?tab=journal');
  // The jobs of the host, newest first: a job sent would take the first row, whatever the cap.
  const jobIds = () =>
    page
      .getByRole('region', { name: 'Actions', exact: true })
      .getByRole('row')
      .filter({ has: page.getByRole('cell') })
      .getByRole('cell')
      .first()
      .allInnerTexts();
  const actions = page.getByRole('button', { name: /^Actions/ });
  await expect(actions).toBeVisible();
  const before = await jobIds();

  await actions.click();
  await page.getByRole('menuitem', { name: /^Drain/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('disk swap');
  await expect(dialog.getByRole('button', { name: 'Drain c001' })).toBeEnabled();

  await setRole(page, 'Viewer', { behindDialog: true });
  await expect(dialog).toBeHidden();
  await expect(lock(page, 'Host pages')).toBeVisible();

  // Nothing was sent: the simulator takes an action at once, so a job would be listed as soon as
  // the page is back.
  await setRole(page, 'Operator');
  await expect(page.getByRole('button', { name: /^Actions/ })).toBeVisible();
  expect(await jobIds()).toEqual(before);
});

test("a viewer opens an alert's detail without actions", async ({ page }) => {
  await page.goto('/alerts');
  await setRole(page, 'Viewer');
  // The first group starts open: its first row opens the drawer.
  await page.locator('[data-alert-fp]').first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/alert=/);
  await expect(drawer.getByRole('button', { name: 'Alertmanager' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /^Silence/ })).toHaveCount(0);
  // No link to the host page (operator only); "Show all" opens the Alerts list, open to everyone.
  await expect(drawer.locator('a[href^="/hosts"]')).toHaveCount(0);

  await setRole(page, 'Operator', { behindDialog: true });
  await expect(drawer.getByRole('button', { name: 'Silence this alert 2 h' })).toBeVisible();
});
