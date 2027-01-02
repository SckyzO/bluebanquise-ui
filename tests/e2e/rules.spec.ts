import { expect, test } from '@playwright/test';

test("mg1's memory chart leads to its rule, and the rule to its alert", async ({ page }) => {
  // As in thresholds.spec.ts: the alert fires 95 s after the demo opens.
  await page.clock.install();
  await page.goto('/hosts/mg1/metrics');
  const memory = page.locator('[data-metric="memory"]');
  await expect(memory).toContainText('Pending HostOutOfMemory');
  await page.clock.fastForward('01:35');
  await expect(memory).toContainText('Firing HostOutOfMemory');
  await memory.getByRole('link', { name: 'HostOutOfMemory' }).click();

  await expect(page).toHaveURL(/\/alerts\?tab=rules&q=HostOutOfMemory$/);
  await expect(page.getByRole('tab', { name: /^Rules/ })).toHaveAttribute('aria-selected', 'true');
  const rows = page.getByRole('table', { name: 'Rules' }).locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("On the host's Memory used chart");
  await rows.getByRole('link', { name: 'Alerts of HostOutOfMemory: 1 firing mg1' }).click();

  await expect(page).toHaveURL(/\/alerts\?q=HostOutOfMemory$/);
  await expect(page.getByRole('tab', { name: /^Alerts/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-group]')).toHaveCount(1);
  await expect(page.locator('[data-alert-fp]')).toContainText('mg1');
});

test('the Rules tab keeps its chip and its search over a reload', async ({ page }) => {
  await page.goto('/alerts');
  await page.getByRole('tab', { name: /^Rules/ }).click();
  await page.getByRole('button', { name: /^Critical/ }).click();
  await page.getByRole('textbox', { name: /^Search the/ }).fill('memory');
  await expect(page).toHaveURL(/\/alerts\?tab=rules&rule=critical&q=memory$/);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Critical/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByRole('textbox', { name: /^Search the/ })).toHaveValue('memory');
  const rows = page.getByRole('table', { name: 'Rules' }).locator('tbody tr');
  await expect(rows).toHaveText([/^HostOutOfMemory/, /^HostSwapUsageHigh/]);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
]) {
  test.describe(`at ${viewport.width} px, with the sidebar open`, () => {
    test.use({ viewport });

    test('every column of the Rules tab shows without a sideways scroll', async ({ page }) => {
      await page.goto('/alerts?tab=rules');
      const table = page.getByRole('table', { name: 'Rules' });
      const now = table.getByRole('link', { name: /^Alerts of BlueBanquiseHostError: / });
      await expect(now).toBeVisible();
      const { hidden, past } = await table.evaluate((el) => {
        const box = el.parentElement!;
        const edge = box.getBoundingClientRect().left + box.clientLeft + box.clientWidth;
        const last = [...el.querySelectorAll('tr > :last-child')];
        return {
          hidden: box.scrollWidth - box.clientWidth,
          past: Math.max(...last.map((cell) => cell.getBoundingClientRect().right)) - edge,
        };
      });
      expect(hidden).toBe(0);
      expect(past).toBeLessThanOrEqual(0.5);
      // Nor does what is in a cell go past it.
      const cut = await table
        .getByRole('cell')
        .evaluateAll((cells) =>
          cells.filter((td) => td.scrollWidth > td.clientWidth).map((td) => td.textContent)
        );
      expect(cut).toEqual([]);
      // Each column's name is on one line, beside its sort icon.
      const tall = await table.getByRole('columnheader').evaluateAll((headers) =>
        headers
          .filter((th) => {
            const words = document.createRange();
            words.selectNodeContents(th);
            const tops = [...words.getClientRects()].map((box) => box.top);
            return Math.max(...tops) - Math.min(...tops) > 8;
          })
          .map((th) => th.textContent)
      );
      expect(tall).toEqual([]);
      // The longest name of the demo stays on one line.
      const name = table.getByText('HostPhysicalComponentTooHot', { exact: true });
      expect(await name.evaluate((el) => el.getClientRects().length)).toBe(1);
    });
  });
}
