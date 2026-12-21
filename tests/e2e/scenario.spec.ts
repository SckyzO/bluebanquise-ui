import { expect, test } from '@playwright/test';

test('the GPU scenario runs to the end and g042 is back to OK', async ({ page }) => {
  // The Slurm pack reads its data every 30 s: the federated state may follow the last step by up to
  // that long, in real time, so the last check waits for it instead of sleeping.
  test.setTimeout(60_000);
  await page.goto('/hosts/g042');
  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'GPU failure on g042' }).click();
  // Stay on g042 for the whole run: its page is where the incident ends.
  await page.getByLabel('Follow').click();

  // The Director's steps: out of production, the host's Back to production card has its own.
  const steps = page
    .getByRole('region', { name: 'Director' })
    .getByRole('list', { name: 'Steps' })
    .getByRole('listitem');
  const total = await steps.count();
  expect(total).toBeGreaterThan(1);

  // Each click must move the step indicator, and no step may be refused. The steps are not spaced
  // out: the Director owns the effects of a step (the on_fail drain too) and flushes them when the
  // next one runs.
  const next = page.getByRole('button', { name: /^(Start|Next step)$/ });
  for (let i = 0; i < total; i++) {
    await next.click();
    await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
    await expect(page.getByText('Step refused')).toHaveCount(0);
  }
  await expect(next).toBeDisabled();

  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();
  // Supervision's value is the only "OK" among the four tiles (Slurm says Idle, Power On, Alerts
  // None firing), so this reads that tile's word.
  await expect(
    page.getByRole('region', { name: 'Systems' }).getByText('OK', { exact: true })
  ).toBeVisible({
    timeout: 40_000,
  });

  // The host is back in production: the card is gone and the verdict says so. Resumed while it
  // still boots from the GPU swap's reset, g042 does not respond in Slurm until its boot ends, a
  // few seconds after the probe says OK.
  await expect(page.getByRole('region', { name: 'Back to production', exact: true })).toHaveCount(
    0,
    { timeout: 40_000 }
  );
  await expect(page.getByText('In production', { exact: true }).first()).toBeVisible({
    timeout: 40_000,
  });
});
