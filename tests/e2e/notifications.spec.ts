import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { bootFromNetwork } from './helpers';

// The button of a notification at the bottom right, in a real browser: the toast gives the focus back
// to what had it when its button loses it, which jsdom does not play.

/** Starts a scenario from `path`, stays on it, and hides the Director. */
async function start(page: Page, path: string, scenario: string) {
  await page.goto(`${path}?director=1`);
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: scenario }).click();
  const follow = director.getByRole('switch', { name: /^Follow/ });
  if (await follow.isChecked()) await follow.click();
  await expect(follow).not.toBeChecked();
  await director.getByRole('button', { name: 'Start' }).click();
  await page.keyboard.press('Shift+D');
  await expect(director).toHaveCount(0);
}

const toast = (page: Page, title: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: title });

for (const { width, height, before, after } of [
  // The detail gives the focus back to what had it before the toast.
  { width: 1440, height: 900, before: 'the bell', after: 'the bell' },
  // Nothing had it, and the row of the alert is in a folded group.
  { width: 390, height: 844, before: 'nothing', after: 'its group' },
]) {
  test(`the button of an alert opens its detail, with the focus in it, then on ${after}, at ${width} px`, async ({
    page,
  }) => {
    await start(page, '/slurm', 'GPU failure on g042');
    await page.setViewportSize({ width, height });
    const bell = page.getByRole('button', { name: /^Notifications/ });
    if (before === 'the bell') await bell.focus();
    else {
      // The Director gave it to its badge as it closed.
      const badge = page.getByRole('button', { name: /Simulated cluster$/ });
      await expect(badge).toBeFocused();
      await badge.blur();
      await expect(page.locator(':focus')).toHaveCount(0);
    }
    await toast(page, 'GPUThermal')
      .getByRole('button', { name: 'See alert' })
      .click({ timeout: 20_000 });

    await expect(page).toHaveURL(/\/alerts\?alert=[^&]+$/);
    const detail = page.getByRole('dialog');
    await expect(detail).toContainText('g042');
    await expect(detail.locator(':focus')).toHaveCount(1);
    // The toast has gone, and has not taken the focus with it.
    await expect(toast(page, 'GPUThermal')).toHaveCount(0);
    await expect(detail.locator(':focus')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(detail).toHaveCount(0);
    const group = page.locator('[data-group="GPUThermalThrottling"]');
    await expect(after === 'the bell' ? bell : group).toBeFocused();
  });
}

test('the button of a group opens the list with these alerts only', async ({ page }) => {
  await start(page, '/slurm', 'Rack r05 power loss');
  await toast(page, 'NodeDown')
    .getByRole('button', { name: 'See alerts' })
    .click({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/alerts\?q=NodeDown&rack=r05$/);
  // The demo has a NodeDown on another rack too.
  await expect(page.getByText(/^32 alerts in 1 group\b/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeFocused();
});

test('the button of an action opens its result, with the focus in it, then on what had it', async ({
  page,
}) => {
  await page.goto('/hosts');
  // No toast says what an open result shows: it is closed before the end.
  await bootFromNetwork(page, 'c[328-330]', false);
  const search = page.getByRole('button', { name: /^Search/ }).first();
  await search.focus();
  await toast(page, 'Next boot: network (PXE)')
    .getByRole('button', { name: 'See result' })
    .click({ timeout: 20_000 });
  const result = page.getByRole('dialog', {
    name: 'Next boot: network (PXE): 1 of 3 failed',
  });
  await expect(result.locator(':focus')).toHaveCount(1);
  await expect(toast(page, 'Next boot: network (PXE)')).toHaveCount(0);
  await expect(result.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(result).toHaveCount(0);
  await expect(search).toBeFocused();
});

test('an action that runs has a line in the bell, which opens its window until the result', async ({
  page,
}) => {
  await page.goto('/hosts');
  await bootFromNetwork(page, 'c[328-330]', false);
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleDescription('1 action running');
  await bell.click();
  const line = page.getByRole('button', {
    name: /^Operation: Next boot: network \(PXE\).*Running/,
  });
  await expect(line).toContainText('by you · 3 nodes: c[328-330]');
  await line.click();
  const title = page.getByRole('dialog', { name: /^Next boot: network/ }).getByRole('heading', {
    level: 2,
  });
  await expect(title).toHaveText('Next boot: network (PXE): 1 of 3 failed', { timeout: 20_000 });
  await expect(bell).not.toHaveAccessibleDescription(/running/);
  await expect(toast(page, 'Next boot: network (PXE)')).toHaveCount(0);
});

test('a service that stops answering has a toast that opens the Overview, and a line, as its return', async ({
  page,
}) => {
  await page.goto('/slurm?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Stop Prometheus' }).click();
  await page.keyboard.press('Shift+D');
  await expect(director).toHaveCount(0);
  const down = toast(page, 'Prometheus does not answer');
  await expect(down).toContainText('no new alert can fire.');
  await down.getByRole('button', { name: 'See services' }).click();
  await expect(page.getByRole('heading', { name: 'Cluster overview', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: '5 of 6 services OK' })).toBeVisible();

  await page.keyboard.press('Shift+D');
  await director.getByRole('button', { name: 'Start Prometheus' }).click();
  await page.keyboard.press('Shift+D');
  await expect(toast(page, 'Prometheus answers again')).toBeVisible();
  await page.getByRole('button', { name: /^Notifications/ }).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText('Prometheus does not answer')).toBeVisible();
  await expect(panel.getByText(/^After \d+ seconds? without an answer\.$/)).toBeVisible();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
  expect(await axeViolations(page)).toEqual([]);
});
