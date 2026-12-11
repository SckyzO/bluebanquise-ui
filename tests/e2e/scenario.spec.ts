import { expect, test } from '@playwright/test';

test('the GPU scenario runs to the end and g042 is back to OK', async ({ page }) => {
  // The Slurm pack reads its data every 30 s: the federated state follows the last step by up to
  // that long, in real time.
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Cluster overview', level: 1 })).toBeVisible();

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'GPU failure on g042' }).click();

  // Follow is on: the app navigates to g042 on the first step.
  const next = page.getByRole('button', { name: /^(Start|Next step)$/ });
  while (await next.isEnabled()) {
    await next.click();
    // A step's Slurm job runs for a moment (160 ms a node): the next step is refused while it does.
    await page.waitForTimeout(500);
  }
  await expect(page.getByText('Step refused')).toHaveCount(0);

  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();
  // The innermost div that holds the label and the badge.
  const federated = page.locator('div').filter({ hasText: /^Federated stateOK$/ });
  await expect(federated.last()).toBeVisible({ timeout: 40_000 });
});
