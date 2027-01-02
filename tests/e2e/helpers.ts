// Helpers shared by the specs. Not a spec itself: Playwright collects `*.spec.ts` only.
import { expect, type Locator, type Page } from '@playwright/test';

type Box = { x: number; y: number; width: number; height: number };

/**
 * The box of each locator, all read in one frame. The page can still move after an action (a
 * transition, a scroll that follows it), so boxes read one call after the other may come from
 * different frames: compare the places of two elements with this, not with two `boundingBox()`.
 */
export async function boxes<T extends Locator[]>(
  page: Page,
  ...locators: T
): Promise<{ [K in keyof T]: Box }> {
  const elements = await Promise.all(locators.map((l) => l.elementHandle()));
  const read = await page.evaluate(
    (els) =>
      els.map((el) => {
        if (el === null || el.getClientRects().length === 0) return null;
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      }),
    elements
  );
  const missing = locators.filter((_, i) => read[i] === null);
  if (missing.length > 0) throw new Error(`No box for ${missing.join(', ')}`);
  return read as { [K in keyof T]: Box };
}

/** The counter of what is new since the visit, beside the title. */
export const newsCounter = (page: Page) => page.getByRole('button', { name: /^\d+ new$/ });
/** Its window, opened. */
export async function openNews(page: Page): Promise<Locator> {
  await newsCounter(page).click();
  const news = page.getByRole('dialog', { name: /^New since / });
  await expect(news).toBeVisible();
  return news;
}

/**
 * What scrolls sideways at `width` px: the document, and each ancestor of `main` wider inside than
 * that, as "html (412)" or "div (431)"; empty when nothing does. The app scrolls inside the shell,
 * not the document, so the document's own width proves nothing.
 */
export async function scrollWidths(page: Page, width: number): Promise<string[]> {
  return page.evaluate((width) => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > width) out.push(`html (${root.scrollWidth})`);
    for (let el = document.querySelector('main'); el; el = el.parentElement) {
      if (el.scrollWidth > width) out.push(`${el.tagName.toLowerCase()} (${el.scrollWidth})`);
    }
    return out;
  }, width);
}

/**
 * Waits for the clipboard to hold `text`, as pasted in a page of its own. The tests reach the app
 * over plain http, as many a site does: the browser gives such a page no `navigator.clipboard`, to
 * write nor to read.
 */
export async function expectCopied(page: Page, text: string) {
  const reader = await page.context().newPage();
  await reader.setContent('<textarea></textarea>');
  const area = reader.getByRole('textbox');
  await expect(async () => {
    await area.fill('');
    await area.press('ControlOrMeta+v');
    expect(await area.inputValue()).toBe(text);
  }).toPass({ timeout: 5_000 });
  await reader.close();
  await page.bringToFront();
}

/** The tabs of Settings, by their key in the URL, with the label each one shows. */
export const SETTINGS_TAB_LABELS = {
  general: 'General',
  pages: 'Pages',
  'node-map': 'Node map',
  operations: 'Operations',
  data: 'Data & deployment',
} as const;

/**
 * Switches the role from the user menu, and waits for the menu to be gone: it stays in the page
 * while it fades out, where later queries, measurements and screenshots would still find it. The
 * role lives in memory and is operator on every load.
 */
export async function switchRole(page: Page, role: 'Viewer' | 'Operator' | 'Admin'): Promise<void> {
  const item = page.getByRole('menuitem', { name: new RegExp(`^${role}:`) });
  await page.getByRole('button', { name: 'jdoe' }).click();
  await item.click();
  await expect(page.getByRole('menu').filter({ has: item })).toHaveCount(0);
}

/**
 * Opens `path` on the demo's cluster of that size. The size lives in memory and is Medium on every
 * load, so the Director changes it, and is closed again. `loaded` runs before it does.
 */
export async function openAtSize(
  page: Page,
  size: 'Small' | 'Medium' | 'Large',
  path = '/',
  loaded?: () => Promise<void>
): Promise<void> {
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}director=1`);
  const director = page.getByRole('region', { name: 'Director' });
  const button = director.getByRole('button', { name: size, exact: true });
  await expect(button).toBeVisible();
  await loaded?.();
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await director.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(director).toHaveCount(0);
}

/**
 * The Alerts page of the large cluster, as whoever comes to it finds it: a group that was open on
 * the 488 hosts stays open as it grows, so the list is left and opened again. `loaded`: as above.
 */
export async function openStorm(page: Page, loaded?: () => Promise<void>): Promise<void> {
  await openAtSize(page, 'Large', '/alerts', loaded);
  await page.getByRole('tab', { name: /^Rules/ }).click();
  await expect(page.locator('[data-group]')).toHaveCount(0);
  await page.getByRole('tab', { name: /^Alerts/ }).click();
  await expect(page.locator('[data-group="NodeDown"]')).toBeVisible();
}

/** On a page with the Director open: rack r05 (c[129-160]) without power, and the Director hidden. */
export async function cutRackR05(page: Page): Promise<void> {
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
  // The steps open their own views: stay on this one.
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

/**
 * Opens Settings on `tab` as the admin. The role lives in memory and is operator on every load, so
 * it is switched from the user menu first, and Settings is reached from the sidebar link the admin
 * gets: a `goto` would reload the page and reset the role.
 */
export async function openSettings(
  page: Page,
  tab: 'general' | 'pages' | 'node-map' | 'operations' | 'data'
): Promise<void> {
  await page.goto('/');
  await switchRole(page, 'Admin');
  // Below 1024 px the sidebar is a drawer: open it first.
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.locator('a[href="/settings"]').click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  const trigger = page.getByRole('tab', { name: SETTINGS_TAB_LABELS[tab] });
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-selected', 'true');
}

// A viewer or an operator can do this: the section reads no role.
export async function chooseOwnStyle(page: Page) {
  await page.getByText('My own style', { exact: true }).click();
}

// The app scrolls inside the shell, not the document: every ancestor of the section that holds
// more than the screen, no box of the section ending past the screen, and the open panel in it.
export async function expectNoSidewaysScroll(section: Locator, panel: Locator) {
  const wide = await section.evaluate((el) => {
    const out: string[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      if (e.scrollWidth > e.clientWidth + 1) {
        out.push(`${e.tagName.toLowerCase()} ${e.scrollWidth} > ${e.clientWidth}`);
      }
    }
    // A table scrolls sideways on its own, in its own box (as phone.spec.ts allows), with all it holds.
    for (const box of el.querySelectorAll('*')) {
      if (box.closest('table') !== null) continue;
      const r = box.getBoundingClientRect();
      if (r.width > 1 && r.right > window.innerWidth + 0.5) {
        out.push(`${box.tagName.toLowerCase()} ends at ${Math.round(r.right)}`);
      }
    }
    return out.slice(0, 8);
  });
  expect(wide).toEqual([]);
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
}

/**
 * From Hosts, sets the next boot of `nodes`, a set of several, to the network, waits for the result
 * unless `isOver` is false, and closes it: how to get a job that fails, on the nodes whose BMC does not answer (c330 in the
 * seed).
 * The nodes are ticked at 1440 px, as a phone has a box per card; the page ends at the size it had.
 */
export async function bootFromNetwork(page: Page, nodes: string, isOver = true): Promise<void> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 900 });
  // By the field: a load would build the world again.
  const field = page.getByRole('textbox', { name: 'Nodes' });
  await field.fill(nodes);
  await field.press('Enter');
  await expect(page.getByText(/^\d+ of 488 hosts\b/)).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
  await page
    .locator('[data-selection-bar]')
    .getByRole('button', { name: /^Power/ })
    .click();
  await page.getByRole('menuitem', { name: /^Network \(PXE\)/ }).click();
  const dialog = page.getByRole('dialog', { name: /^Next boot: network \(PXE\)/ });
  await dialog.getByRole('textbox', { name: /^Reason/ }).fill('reinstall');
  // Many nodes ask for their count.
  const count = /(\d+) nodes/.exec((await dialog.getByRole('heading').first().textContent())!)![1]!;
  const typed = dialog.getByRole('textbox', { name: `Type ${count} to confirm` });
  if (await typed.isVisible()) await typed.fill(count);
  await dialog.getByRole('button', { name: /^Next boot: network \(PXE\) on / }).click();
  // Retry comes with the results, which Operation gives at the end: 16 nodes every 1.3 s, so 13 s
  // for 147.
  if (isOver) {
    await expect(dialog.getByRole('button', { name: /^Retry/ }).first()).toBeVisible({
      timeout: 30_000,
    });
  }
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize(size);
}
