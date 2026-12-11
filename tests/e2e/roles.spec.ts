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

test('viewer sees the lock on /hosts/c017, /slurm and /logs', async ({ page }) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();

  await setRole(page, 'Viewer');
  await expect(lock(page, 'Host pages')).toBeVisible();

  await page.getByRole('link', { name: 'Slurm' }).click();
  await expect(lock(page, 'Slurm pages')).toBeVisible();

  await page.getByRole('link', { name: 'Logs' }).click();
  await expect(lock(page, 'Logs')).toBeVisible();
});

test('switching to viewer with the Drain dialog open closes it and sends nothing', async ({
  page,
}) => {
  await page.goto('/hosts/c001');
  const audit = page.getByRole('region', { name: 'Events' }).getByText('Audit line');
  await expect(page.getByRole('button', { name: 'Drain' })).toBeVisible();
  const before = await audit.count();

  await page.getByRole('button', { name: 'Drain' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('disk swap');
  await expect(dialog.getByRole('button', { name: 'Drain' })).toBeEnabled();

  await setRole(page, 'Viewer', { behindDialog: true });
  await expect(dialog).toBeHidden();
  await expect(lock(page, 'Host pages')).toBeVisible();

  // Nothing was sent: after a few ticks of the simulator, the host has no new audit line.
  await page.waitForTimeout(2_500);
  await setRole(page, 'Operator');
  await expect(page.getByRole('button', { name: 'Drain' })).toBeVisible();
  await expect(audit).toHaveCount(before);
});
