// Helpers shared by the specs. Not a spec itself: Playwright collects `*.spec.ts` only.
import { expect, type Page } from '@playwright/test';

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

/** The tabs of Settings, by their key in the URL, with the label each one shows. */
export const SETTINGS_TAB_LABELS = {
  general: 'General',
  pages: 'Pages',
  'node-map': 'Node map',
  operations: 'Operations',
  data: 'Data & deployment',
} as const;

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
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();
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
