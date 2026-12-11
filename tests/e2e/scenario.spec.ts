import { expect, test } from '@playwright/test';

test('the GPU scenario runs to the end and g042 is back to OK', async ({ page }) => {
  // The Slurm pack reads its data every 30 s: the federated state may follow the last step by up to
  // that long, in real time, so the last check waits for it instead of sleeping.
  test.setTimeout(60_000);
  await page.goto('/hosts/g042');
  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'GPU failure on g042' }).click();
  // Stay on g042 for the whole run, so its Actions table is there to tell when a job has ended.
  await page.getByLabel('Follow').click();

  const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  const total = await steps.count();
  expect(total).toBeGreaterThan(1);

  // A step is refused while a Slurm job of the step before still runs (160 ms a node), and a refused
  // step leaves the Director where it was. So the next click waits for the end of the running job
  // (no "n/m" progress badge in Actions), and the step indicator must then move.
  const running = page.getByRole('table', { name: 'Actions on this host' }).getByText(/^\d+\/\d+$/);
  const next = page.getByRole('button', { name: /^(Start|Next step)$/ });
  for (let i = 0; i < total; i++) {
    await expect(running).toHaveCount(0);
    await next.click();
    await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
    await expect(page.getByText('Step refused')).toHaveCount(0);
  }
  await expect(next).toBeDisabled();

  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Federated state' })).toContainText('OK', {
    timeout: 40_000,
  });
});
