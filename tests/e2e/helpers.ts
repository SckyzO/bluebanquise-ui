// Helpers shared by the specs. Not a spec itself: Playwright collects `*.spec.ts` only.
import type { Page } from '@playwright/test';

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
