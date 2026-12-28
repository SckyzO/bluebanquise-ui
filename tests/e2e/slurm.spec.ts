import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
});

test('c[010-001] shows the range error and Drain stays disabled', async ({ page }) => {
  await page.getByLabel('Nodes').fill('c[010-001]');
  await page.getByLabel('Reason').fill('disk swap');
  await expect(page.getByText(/goes backwards/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drain', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeDisabled();
});

test('io01 shows "Not Slurm nodes: io01"', async ({ page }) => {
  await page.getByLabel('Nodes').fill('io01');
  await expect(page.getByText('Not Slurm nodes: io01')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drain', exact: true })).toBeDisabled();
});

test('drain c[001-004] "disk swap" lists 4 nodes as "[jdoe] disk swap"', async ({ page }) => {
  const rows = page.getByRole('table', { name: 'Out of production in Slurm' }).getByRole('row');
  const listed = rows.filter({ has: page.getByRole('cell', { name: '[jdoe] disk swap' }) });
  // The table is not empty before (nodes drained by others), and holds none of ours.
  await expect(rows.nth(1)).toBeVisible();
  await expect(listed).toHaveCount(0);

  await page.getByLabel('Nodes').fill('c[001-004]');
  await page.getByLabel('Reason').fill('disk swap');
  await page.getByRole('button', { name: 'Drain', exact: true }).click();

  await expect(listed).toHaveCount(4);
  // Each one says when Slurm set the reason, none shows the dash of an unknown date.
  await expect(listed.locator('time')).toHaveCount(4);
  await expect(listed.getByRole('cell', { name: 'unknown' })).toHaveCount(0);
  for (const node of ['c001', 'c002', 'c003', 'c004']) {
    await expect(
      listed.filter({ has: page.getByRole('cell', { name: node, exact: true }) })
    ).toHaveCount(1);
  }
});

test.describe('partitions table at 1 440 px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('shows all its columns without a sideways scroll', async ({ page }) => {
    await page.getByRole('radio', { name: 'Table' }).click();
    const table = page.getByRole('table', { name: 'Partitions by node state' });
    await expect(table).toBeVisible();
    // The scroll box of the table, the nearest ancestor that scrolls sideways.
    const box = await table.evaluate((el) => {
      let b: HTMLElement | null = el.parentElement;
      while (b && !/(auto|scroll)/.test(getComputedStyle(b).overflowX)) b = b.parentElement;
      return b ? { scroll: b.scrollWidth, client: b.clientWidth } : null;
    });
    // The scroll box is there, and has a width: a missing one cannot pass as 0.
    expect(box).not.toBeNull();
    expect(box!.client).toBeGreaterThan(0);
    expect(box!.scroll - box!.client).toBeLessThanOrEqual(0);
  });
});
