import { expect, test, type Locator } from '@playwright/test';
import { boxes, openAtSize, openSettings } from './helpers';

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
  test.setTimeout(120_000);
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

test('the cluster becomes small, stays so after a reset, and is medium again after a reload', async ({
  page,
}) => {
  await openAtSize(page, 'Small', '/hosts');
  const count = (hosts: number) =>
    expect(page.getByText(new RegExp(`^${hosts} hosts, `))).toBeVisible();
  await count(20);
  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'Reset cluster' }).click();
  await count(20);
  await page.reload();
  await count(488);
});

test('the Director fits in a screen of 720 px, with the steps of a scenario', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'GPU failure on g042' }).click();
  await expect(director.getByRole('list', { name: 'Steps' })).toBeVisible();
  const [panel] = await boxes(page, director);
  expect(panel.y).toBeGreaterThanOrEqual(0);
  expect(panel.y + panel.height).toBeLessThanOrEqual(720);
});

for (const { width, height } of [
  { width: 2560, height: 1440 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`at ${width} x ${height}, the step that runs stays in sight in the list`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?director=1');
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'GPU failure on g042' }).click();
    const list = director.getByRole('list', { name: 'Steps' });
    const current = list.locator('[aria-current="step"]');
    const inSight = () =>
      expect(async () => {
        const [box, step] = await boxes(page, list, current);
        expect(step.y).toBeGreaterThanOrEqual(box.y - 1);
        expect(step.y + step.height).toBeLessThanOrEqual(box.y + box.height + 1);
      }).toPass({ timeout: 5_000 });
    for (let i = 1; i <= 8; i++) {
      await page.keyboard.press('PageDown');
      await expect(list.getByRole('listitem').nth(i - 1)).toHaveAttribute('aria-current', 'step');
      await inSight();
    }
    // Opened again, the card shows where the scenario is.
    await director.getByRole('button', { name: 'Collapse the Director' }).click();
    // From the keyboard: the notice of an alert can lie over the pill.
    await page.getByRole('button', { name: 'Expand the Director' }).press('Enter');
    await inSight();
    // Another scenario starts at the top of its list.
    await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
  });
}

for (const { width, height } of [
  { width: 2560, height: 1440 },
  { width: 1366, height: 768 },
  { width: 800, height: 900 },
  { width: 390, height: 740 },
]) {
  test(`at ${width} x ${height}, a notice covers neither the Director nor the Save bar`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-12-11T09:00:00Z') });
    await page.setViewportSize({ width, height });
    await openSettings(page, 'general');
    await page.keyboard.press('Shift+D');
    const director = page.locator('[data-director]');
    const notice = page.locator('[data-sonner-toast]').filter({ hasText: 'does not answer' });
    const bar = page.getByRole('region', { name: 'Unsaved changes' });
    const clear = (...others: Locator[]) =>
      expect(async () => {
        const [n, ...rest] = await boxes(page, notice, ...others);
        expect(n.x).toBeGreaterThanOrEqual(0);
        expect(n.y).toBeGreaterThanOrEqual(0);
        for (const o of rest) {
          const apart =
            n.x + n.width <= o.x ||
            o.x + o.width <= n.x ||
            n.y + n.height <= o.y ||
            o.y + o.height <= n.y;
          expect(apart).toBe(true);
        }
      }).toPass({ timeout: 5_000 });
    // With the steps of a scenario, the card is at its tallest.
    await page.getByRole('button', { name: 'GPU failure on g042' }).click();
    await page.getByRole('button', { name: 'Stop Prometheus' }).click();
    await expect(async () => {
      await page.clock.runFor(5_000);
      await expect(notice).toBeVisible({ timeout: 200 });
    }).toPass({ timeout: 20_000 });
    // The pointer on it keeps it there.
    await notice.hover();
    await clear(director);
    await page.getByRole('main').getByRole('textbox').first().fill('another name');
    await expect(bar).toBeVisible();
    await clear(director, ...(width < 800 ? [] : [bar]));
    await page.getByRole('button', { name: 'Collapse the Director' }).click();
    await notice.hover();
    await clear(director, bar);
  });
}

test('a host page open when its host goes says so, and nothing breaks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/hosts/c300?director=1');
  await expect(page.getByRole('heading', { name: 'c300', level: 1 })).toBeVisible();
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Small', exact: true }).click();
  await expect(page.getByText('It is not in the inventory.')).toBeVisible();
  await director.getByRole('button', { name: 'Medium', exact: true }).click();
  await expect(page.getByText('It is not in the inventory.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'c300', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Director says that it makes the large cluster before the page stops', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/hosts?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  const large = director.getByRole('button', { name: 'Large', exact: true });
  // The page notes it by itself: Playwright may look only once the line is gone. The cluster must
  // not be made before the end of the frame that draws the line.
  await director.evaluate((panel) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const note = () => {
      const making = panel.querySelector('[role="status"]')?.textContent ?? '';
      if (making !== '' && !seen.includes('said')) {
        seen.push('said', making);
        requestAnimationFrame(() => seen.push('drawn'));
      }
      const pressed = panel.querySelector('[aria-label="Cluster"] [aria-pressed="true"]');
      if (pressed?.textContent === 'Large' && !seen.includes('made')) seen.push('made');
    };
    new MutationObserver(note).observe(panel, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
  await large.click();
  await expect(large).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(large).toBeFocused();
  await expect(page.getByText(/^10\s000 hosts, /)).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen).toEqual(['said', 'Making the cluster…', 'drawn', 'made']);
});

for (const { width, name } of [
  { width: 1440, name: 'Simulated cluster' },
  { width: 390, name: 'Demo Simulated cluster' },
]) {
  test(`at ${width} px, the badge opens and closes the Director over the page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/hosts/c017');
    const badge = page.getByRole('button', { name, exact: true });
    const director = page.getByRole('region', { name: 'Director' });
    await expect(badge).toHaveAttribute('aria-expanded', 'false');
    await badge.click();
    await expect(director).toBeVisible();
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[role="tooltip"].opacity-100')).toContainText('Hide the Director');
    // The Director leaves the badge within reach.
    await badge.click();
    await expect(director).toHaveCount(0);
    // The keyboard does the same.
    await badge.press('Enter');
    await expect(director).toBeVisible();
    await director.getByRole('button', { name: 'Close' }).click();
    await expect(badge).toHaveAttribute('aria-expanded', 'false');
    await expect(badge).toBeFocused();
    await badge.press('Enter');
    await director.getByRole('button', { name: 'Close' }).press('Escape');
    await expect(director).toHaveCount(0);
    await expect(badge).toBeFocused();
    await expect(page).toHaveURL(/\/hosts\/c017$/);
  });
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the badge opens and closes the Director, and leaves no tooltip over the page', async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    const badge = page.getByRole('button', { name: /Simulated cluster$/ });
    const director = page.getByRole('region', { name: 'Director' });
    const tooltip = page.locator('[role="tooltip"].opacity-100');
    await badge.tap();
    await expect(director).toBeVisible();
    await expect(badge).toBeFocused();
    await expect(tooltip).toHaveCount(0);
    await badge.tap();
    await expect(director).toHaveCount(0);
    await expect(tooltip).toHaveCount(0);
  });
});
