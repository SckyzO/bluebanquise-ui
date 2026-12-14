import { expect, test } from '@playwright/test';

test("an admin's Grafana link reaches the Open in Grafana toast", async ({ page }) => {
  await page.goto('/settings?tab=configuration');
  // The role lives in memory and is operator on every load: switch from the user menu.
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

  await page.getByRole('textbox', { name: 'Grafana' }).fill('http://grafana.example:3000/d/x/node');

  // The override is saved in the browser; a load resets the role to operator, enough for the host page.
  await page.goto('/hosts/c017');
  await page.getByRole('button', { name: 'Open in Grafana' }).click();
  await expect(
    page.getByText('Would open http://grafana.example:3000/d/x/node?var-host=c017')
  ).toBeVisible();
});
