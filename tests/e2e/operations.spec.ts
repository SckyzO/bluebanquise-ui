import { expect, test } from '@playwright/test';

test('the journal finds a logbook entry, the Notes chip filters it out, and a viewer sees the lock', async ({
  page,
}) => {
  await page.goto('/operations?tab=journal');
  const journal = page.getByRole('table', { name: 'Journal' });

  await page.getByRole('textbox', { name: 'Search the journal' }).fill('NVMe');
  const entry = journal.getByRole('row').filter({ hasText: 'NVMe swapped' });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('c145');
  await expect(entry).toContainText('RMA 87120');

  // The entry is a logbook one, so the Notes chip leaves it out.
  await page.getByRole('radio', { name: 'Notes' }).click();
  await expect(page).toHaveURL(/kind=notes/);
  // The search still says NVMe, so the table is empty once loaded: wait for that, as placeholder
  // rows hold the body while it loads.
  await expect(page.getByText('Nothing in the journal for these filters.')).toBeVisible();
  await expect(page.getByText('NVMe swapped')).toHaveCount(0);

  // The chip back on Logbook brings it back.
  await page.getByRole('radio', { name: 'Logbook' }).click();
  await expect(journal.getByRole('row').filter({ hasText: 'NVMe swapped' })).toHaveCount(1);

  // The role lives in memory: switch from the user menu, as a user.
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Viewer:/ }).click();
  await expect(page.getByText('The journal is locked')).toBeVisible();
  await expect(page.getByText('NVMe swapped')).toHaveCount(0);
});
