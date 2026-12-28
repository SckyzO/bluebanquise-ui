import { expect, test } from '@playwright/test';

test('Previous step shows the step before again, with its page, and says what it loses', async ({
  page,
}) => {
  await page.goto('/?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
  const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  const previous = director.getByRole('button', { name: 'Previous step' });
  await expect(previous).toBeDisabled();
  await expect(previous).toHaveAccessibleDescription(/what you did by hand is lost/);

  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();

  await previous.click();
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await expect(page.getByText('Step refused')).toHaveCount(0);

  await page.keyboard.press('PageUp');
  await expect(director.getByRole('button', { name: 'Start' })).toBeEnabled();
  await expect(previous).toBeDisabled();
});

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

test('g042 is draining while its job runs, then drained once the power reset has stopped it', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.clock.install({ time: new Date('2026-12-11T09:00:00Z') });
  await page.goto('/hosts/g042?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'GPU failure on g042' }).click();
  await director.getByLabel('Follow').click();
  const next = director.getByRole('button', { name: /^(Start|Next step)$/ });
  const play = async (steps: number) => {
    for (let i = 0; i < steps; i++) {
      await next.click();
      // Past on_fail's delay and a power action's.
      await page.clock.runFor(5_000);
    }
  };
  const slurm = page.getByRole('region', { name: 'Systems' }).getByRole('group', { name: 'Slurm' });

  // Step 4: Supervision drains the node, where job 48107 goes on.
  await play(4);
  await expect(slurm.getByText('Draining', { exact: true })).toBeVisible();
  await expect(
    slurm.getByText(/^By supervision .* ago: ssh_check_gpu_nvidia,drift$/)
  ).toBeVisible();
  await expect(slurm.getByText('1 job still runs', { exact: true })).toBeVisible();
  await expect(page.getByText(/ failed .*; draining, by supervision$/)).toBeVisible();

  // On a phone, the tile keeps its words inside.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(slurm.getByText('1 job still runs', { exact: true })).toBeVisible();
  expect(await slurm.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  // Step 6 resets the power, which puts the job back in the queue.
  await play(2);
  await expect(slurm.getByText('Drained', { exact: true })).toBeVisible();
  await expect(slurm).not.toContainText('still run');
  await expect(page.getByText(/; drained by supervision$/)).toBeVisible();
});
