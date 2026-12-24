import { expect, test } from '@playwright/test';

test("mg1's memory chart leads to its rule, and the rule to its alert", async ({ page }) => {
  // As in thresholds.spec.ts: the alert fires 95 s after the demo opens.
  await page.clock.install();
  await page.goto('/hosts/mg1/metrics');
  const memory = page.locator('[data-metric="memory"]');
  await expect(memory).toContainText('Pending HostOutOfMemory');
  await page.clock.fastForward('01:35');
  await expect(memory).toContainText('Firing HostOutOfMemory');
  await memory.getByRole('link', { name: 'HostOutOfMemory' }).click();

  await expect(page).toHaveURL(/\/alerts\?tab=rules&q=HostOutOfMemory$/);
  await expect(page.getByRole('tab', { name: /^Rules/ })).toHaveAttribute('aria-selected', 'true');
  const rows = page.getByRole('table', { name: 'Rules' }).locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("On the host's Memory used chart");
  await rows.getByRole('link', { name: 'Alerts of HostOutOfMemory: 1 firing mg1' }).click();

  await expect(page).toHaveURL(/\/alerts\?q=HostOutOfMemory$/);
  await expect(page.getByRole('tab', { name: /^Alerts/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-group]')).toHaveCount(1);
  await expect(page.locator('[data-alert-fp]')).toContainText('mg1');
});

test('the Rules tab keeps its chip and its search over a reload', async ({ page }) => {
  await page.goto('/alerts');
  await page.getByRole('tab', { name: /^Rules/ }).click();
  await page.getByRole('button', { name: /^Critical/ }).click();
  await page.getByRole('searchbox').fill('memory');
  await expect(page).toHaveURL(/\/alerts\?tab=rules&rule=critical&q=memory$/);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Critical/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByRole('searchbox')).toHaveValue('memory');
  const rows = page.getByRole('table', { name: 'Rules' }).locator('tbody tr');
  await expect(rows).toHaveText([/^HostOutOfMemory/, /^HostSwapUsageHigh/]);
});
