// Time that passes for a page and its site without being waited for. Playwright holds the clock of the
// page, which runs on between two steps; the site's skips as much (site.ts). BBUI's server keeps the
// real time.
import type { Opened } from './browser';
import { advance, type Site } from './sites';

/**
 * Moves the page and its site on by `stepMs`, until `ms` have passed for the site. A timer of the page
 * that is due runs once a step, so a step is shorter than any period that counts, and under the 30 s
 * after which the page takes itself for asleep (src/app/hidden.ts). The page asks for as much as in
 * real time, but works less or more than it would: only what it holds in memory is to be read after
 * this.
 */
export async function skip(site: Site, opened: Opened, stepMs: number, ms: number) {
  const end = (await advance(site, 0)) + ms;
  let now = 0;
  while (now < end) {
    now = await advance(site, stepMs);
    await opened.page.clock.fastForward(stepMs);
    await opened.quiet();
  }
}
