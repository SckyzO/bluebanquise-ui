import { expect, test } from '@playwright/test';

const ROUTES = [
  { path: '/', h1: 'Cluster overview' },
  { path: '/alerts', h1: 'Alerts' },
  { path: '/operations', h1: 'Operations' },
  { path: '/slurm', h1: 'Slurm' },
  { path: '/logs', h1: 'Logs' },
  { path: '/hosts/c017', h1: 'c017' },
  { path: '/hosts_oldpage/c017', h1: 'c017' },
];

for (const { path, h1 } of ROUTES) {
  test(`${path} renders its h1 with no console error`, async ({ page }) => {
    // A console error is also what a blocked script, style or font reports.
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(path);
    await expect(page.getByRole('heading', { name: h1, level: 1 })).toBeVisible();
    // The default config applies without a warning.
    await expect(page.getByText(/config\.json/)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('the keyboard alone opens and silences an alert', async ({ page }) => {
  await page.goto('/alerts');
  await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();
  await page.keyboard.press('j');
  const row = page.locator('[data-alert-fp]').first();
  await expect(row).toBeFocused();

  // Enter opens the detail, Escape closes it and the focus comes back to the row.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(row).toBeFocused();

  // s silences the focused alert.
  const [name, host] = (await row.locator('.sr-only').first().textContent())!
    .replace(/:\s*$/, '')
    .split(' on ');
  await page.keyboard.press('s');
  // The toast names the focused alert and its host: the silence hit that alert.
  const toast = page
    .locator('[data-sonner-toast]')
    .filter({ hasText: `Silence ${name}` })
    .filter({ hasText: host === 'all hosts' ? 'All hosts' : host! });
  await expect(toast).toBeVisible();
});
