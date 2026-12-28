// What the runs that take pictures share (tests/screens/, tests/pictures/), so that two pictures of
// one page have the same bytes.
import type { Page, PlaywrightTestConfig } from '@playwright/test';

export const FROZEN = new Date('2026-12-11T09:00:00Z');

/**
 * Stops the page's clock at `ms` after FROZEN; call it before the page loads, then again to move the
 * clock on. The simulator builds its world from the clock at load: a fixed time gives the same
 * cluster, the same history and the same ages every time. Timers keep running, so the page settles.
 */
export async function freeze(page: Page, ms = 0): Promise<void> {
  await page.clock.setFixedTime(FROZEN.getTime() + ms);
}

export const STILL: PlaywrightTestConfig['use'] = {
  // The charts draw their lines for 500 ms with requestAnimationFrame, which neither a frozen clock
  // nor the screenshot's `animations: 'disabled'` stops: without this, the last pixels of each
  // curve differ from one run to the next.
  reducedMotion: 'reduce',
  // Chromium otherwise rasters only the part of a tile that changed, and the edge of a rounded
  // corner can come out a shade apart from one run to the next: 5 to 11 of the 60 pictures of
  // make test-screens differed by 1 to 846 pixels between two runs of the same image without it,
  // none with it.
  launchOptions: { args: ['--disable-partial-raster'] },
};
