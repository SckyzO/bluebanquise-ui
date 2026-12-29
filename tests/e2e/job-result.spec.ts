import { expect, test, type Page } from '@playwright/test';
import { bootFromNetwork } from './helpers';

// The nodes of a job that failed, read again once the dialog of the action is closed: from the bell,
// the Overview and the tables of actions.
// Every other node of 293, a set that does not fold: 147, 16 of them in rack r05.
const ODD = Array.from({ length: 147 }, (_, i) => String(2 * i + 1).padStart(3, '0'));
const IN_RACK = ODD.filter((n) => Number(n) >= 129 && Number(n) <= 160).map((n) => `c${n}`);

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });

/** Opens Hosts with rack r05 (c[129-160]) without power, so without its BMCs, and the Director hidden. */
async function hostsWithoutRack(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/hosts?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
  // The steps open their own views: stay on Hosts.
  const follow = director.getByRole('switch', { name: /^Follow/ });
  if (await follow.isChecked()) await follow.click();
  await expect(follow).not.toBeChecked();
  const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  await director.getByRole('button', { name: 'Start' }).click();
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
  // Next step runs what is left of the first at once: the whole rack is down.
  await director.getByRole('button', { name: 'Next step' }).click();
  await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
  await page.keyboard.press('Shift+D');
  await expect(director).toHaveCount(0);
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`the bell gives every node that failed, with the keyboard, at ${width} px`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await hostsWithoutRack(page);
    await bootFromNetwork(page, `c[${ODD.join(',')}]`);
    await page.setViewportSize({ width, height });

    await bell(page).focus();
    await page.keyboard.press('Enter');
    const line = page.getByRole('button', { name: /Operation: Next boot: network \(PXE\) failed/ });
    await expect(line).toContainText('16 of 147 nodes failed: c[129,131,133');
    await line.focus();
    await page.keyboard.press('Enter');
    const result = page.getByRole('dialog', {
      name: 'Next boot: network (PXE): 16 of 147 nodes failed',
    });
    await expect(result.getByRole('button', { name: 'Close', exact: true }).last()).toBeFocused();
    await expect(result.getByRole('list', { name: 'Nodes' }).getByRole('link')).toHaveText(IN_RACK);
    await result.getByRole('button', { name: 'Show the 131' }).press('Enter');
    await expect(result.getByText('c[001,003,005', { exact: false })).toBeFocused();
    // Nothing wider than its box, from the names to the dialog in the page.
    const wide = await result.evaluate((el) =>
      [el, ...el.querySelectorAll('div, ul, p')]
        .filter((e) => !e.matches('.sr-only') && e.scrollWidth > e.clientWidth + 1)
        .map((e) => `${e.tagName} ${e.className}`)
    );
    expect(wide).toEqual([]);
    const box = (await result.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);

    await page.keyboard.press('Escape');
    await expect(result).toHaveCount(0);
    await expect(bell(page)).toBeFocused();
  });
}

for (const width of [1024, 1440, 390]) {
  test(`what a failed action says opens its result, at ${width} px`, async ({ page }) => {
    await page.goto('/hosts');
    await bootFromNetwork(page, 'c[328-330]');
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Overview', exact: true })
      .click();
    await page.setViewportSize({ width, height: 900 });
    const badge = page.getByRole('button', {
      name: '1 of 3 nodes failed, open the result of Operation: Next boot: network (PXE)',
    });
    // On one line, in its row.
    const { height } = (await badge.boundingBox())!;
    expect(height).toBeLessThan(30);
    const past = await badge.evaluate((el) => {
      const cell = el.closest('td, li')!;
      return Math.max(0, el.getBoundingClientRect().right - cell.getBoundingClientRect().right);
    });
    expect(past).toBe(0);

    await badge.press('Enter');
    const result = page.getByRole('dialog', {
      name: 'Next boot: network (PXE): 1 of 3 nodes failed',
    });
    await expect(result.getByRole('button', { name: 'Open c330' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(result).toHaveCount(0);
    await expect(badge).toBeFocused();

    await badge.click();
    await result.getByRole('button', { name: 'Open c330' }).click();
    await expect(page).toHaveURL(/\/hosts\/c330$/);
    await expect(result).toHaveCount(0);

    // The tables of actions have a badge, as on the page of a host.
    await page.getByRole('link', { name: 'Journal', exact: true }).first().click();
    const inTable = page
      .getByRole('button', {
        name: '1 failed, open the result of Operation: Next boot: network (PXE)',
      })
      .locator('visible=true');
    expect((await inTable.boundingBox())!.height).toBeLessThan(30);
    await inTable.press('Enter');
    await expect(result).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inTable).toBeFocused();
  });
}
