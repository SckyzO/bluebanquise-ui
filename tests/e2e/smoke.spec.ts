import { expect, test } from '@playwright/test';

const ROUTES = [
  { path: '/', h1: 'Cluster overview' },
  { path: '/alerts', h1: 'Alerts' },
  { path: '/slurm', h1: 'Slurm' },
  { path: '/logs', h1: 'Logs' },
  { path: '/hosts/c017', h1: 'c017' },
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
