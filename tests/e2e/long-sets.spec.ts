import { expect, test, type Page } from '@playwright/test';

// What a long set of nodes that does not fold leaves of the page: the note dialog, and the notices.
// Every other node of 293: 147, whose folded set has 590 characters.
const ODD = Array.from({ length: 147 }, (_, i) => String(2 * i + 1).padStart(3, '0'));
const DESKTOP = { width: 1440, height: 900 };

/** Opens `item` of the Actions menu of Hosts on the 147 nodes, at `size`. */
async function openOnMany(page: Page, size: { width: number; height: number }, item: RegExp) {
  // They are ticked in the table: a phone has a box per card, and the selection outlives the change.
  await page.setViewportSize(DESKTOP);
  await page.goto(`/hosts?nodes=c[${ODD.join(',')}]`);
  await expect(page.getByText('147 of 488 hosts')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
  await page.setViewportSize(size);
  await page.getByRole('button', { name: /^Actions/ }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

for (const size of [DESKTOP, { width: 390, height: 844 }]) {
  test.describe(`147 nodes that do not fold, at ${size.width} px`, () => {
    /** The notice with this text, once it stands still: small, and inside the page. */
    async function expectSmall(page: Page, text: RegExp) {
      const notice = page.locator('[data-sonner-toast]').filter({ hasText: text });
      await expect(notice).toBeVisible();
      const box = (await notice.boundingBox())!;
      expect(box.height).toBeLessThanOrEqual(140);
      expect(box.width).toBeLessThanOrEqual(size.width);
    }

    test('the note dialog counts them, and keeps its field and its button on screen', async ({
      page,
    }) => {
      await openOnMany(page, size, /^Add note…/);
      const dialog = page.getByRole('dialog', { name: 'Add a note to 147 nodes' });
      const nodes = dialog.getByRole('region', { name: 'Nodes' });
      await expect(nodes).toContainText('c[001,003,005,');
      expect(await nodes.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      // The whole set is there to scroll to, with the keyboard too.
      await expect(nodes).toHaveAttribute('tabindex', '0');
      await expect(dialog.getByRole('textbox', { name: /^Note/ })).toBeInViewport({ ratio: 1 });
      const add = dialog.getByRole('button', { name: 'Add note' });
      await expect(add).toBeInViewport({ ratio: 1 });

      await dialog.getByRole('textbox', { name: /^Note/ }).fill('fan swap');
      await add.click();
      await expectSmall(page, /Note added to 147 nodes \(c\[001,003,005\] and 144 more\)/);
    });

    test('the notices of an action, as it starts and as it ends, stay small', async ({ page }) => {
      await openOnMany(page, size, /^Start maintenance…/);
      const dialog = page.getByRole('dialog', { name: /^Start maintenance on \d+ nodes$/ });
      const count = /\d+/.exec((await dialog.getByRole('heading').first().textContent())!)![0];
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill('fan swap');
      await dialog.getByRole('textbox', { name: `Type ${count} to confirm` }).fill(count);
      await dialog.getByRole('button', { name: `Start maintenance on ${count} nodes` }).click();
      await expectSmall(
        page,
        new RegExp(`Start maintenance on ${count} nodes.*and \\d+ more.*started`)
      );
      await expectSmall(page, /Supervision: Start maintenance done.*and \d+ more, job/);
    });
  });
}
