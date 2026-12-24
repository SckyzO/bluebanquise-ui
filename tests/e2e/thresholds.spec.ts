import { expect, test } from '@playwright/test';

test("mg1's memory alert goes from pending to firing beside its chart", async ({ page }) => {
  // The rule's 5 minutes end 95 s after the demo opens: the page's clock is moved past them.
  await page.clock.install();
  await page.goto('/hosts/mg1/metrics');
  const memory = page.locator('[data-metric="memory"]');
  await expect(memory).toContainText('Pending HostOutOfMemory, warning, fires in 2 min');
  await page.clock.fastForward('01:35');
  await expect(memory).toContainText('Firing HostOutOfMemory, warning, for 0 min');
  await expect(memory).not.toContainText('Pending');
});
