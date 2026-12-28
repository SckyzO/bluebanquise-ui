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

// A row of one line, whatever is in it: a badge, a bar, an avatar or a button. The last one has no
// line under it.
test.describe('the rows of the tables', () => {
  const TABLES = [
    'Partitions by node state',
    'Out of production in Slurm',
    'Running jobs',
    'Slurm drains and resumes',
  ];

  // The bars and the headers of Partitions need more than a 1280 px window has.
  for (const [width, url, names] of [
    [1280, '/slurm', ['Out of production in Slurm', 'Running jobs', 'Slurm drains and resumes']],
    [1440, '/slurm', TABLES],
    [1440, '/hosts/c004/jobs', ['Jobs on this host']],
  ] as const) {
    test(`have room for every column of ${url} at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      for (const name of names) {
        const table = page.getByRole('table', { name });
        await expect(table).toBeVisible();
        const over = await table.evaluate((t) => {
          const box = t.parentElement!;
          return { by: box.scrollWidth - box.clientWidth, width: box.clientWidth };
        });
        expect(over.width, name).toBeGreaterThan(0);
        expect(over.by, name).toBeLessThanOrEqual(0);
      }
    });
  }

  for (const width of [1440, 2560]) {
    test(`are as high in the four tables at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1440 });
      for (const name of TABLES) {
        const rows = page.getByRole('table', { name }).locator('tbody tr');
        await expect(rows.first()).toBeVisible();
        const heights = await rows.evaluateAll((all) =>
          all.map((row) => row.getBoundingClientRect().height)
        );
        for (const height of heights) {
          expect(height, name).toBeGreaterThanOrEqual(48);
          expect(height, name).toBeLessThanOrEqual(51);
        }
      }
    });
  }

  test('are cards of two lines on a phone, with nothing past the edge', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of TABLES) {
      const cards = page.getByRole('list', { name }).locator('li[data-row-key]');
      await expect(cards.first()).toBeVisible();
      for (const card of await cards.evaluateAll((all) =>
        all.map((li) => ({
          height: li.getBoundingClientRect().height,
          over: li.scrollWidth - li.clientWidth,
        }))
      )) {
        expect(card.height, name).toBeGreaterThanOrEqual(60);
        expect(card.height, name).toBeLessThanOrEqual(76);
        expect(card.over, name).toBeLessThanOrEqual(0);
      }
    }
  });
});

test('the nodes of a job open the list of them', async ({ page }) => {
  const table = page.getByRole('table', { name: 'Running jobs' });
  const nodes = table.getByRole('link', { name: /\[/ }).first();
  const set = await nodes.innerText();
  await nodes.click();
  await expect(page).toHaveURL(/\/hosts\?nodes=/);
  await expect(page.getByRole('textbox', { name: 'Nodes' })).toHaveValue(set);
});
