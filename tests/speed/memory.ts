// The part `memory`: what the Overview holds after an hour open, an hour that is skipped and not
// waited for (skip.ts).
import type { CDPSession } from '@playwright/test';
import { newPage, openPage, startBrowser, stillShows } from './browser';
import { OVERVIEW } from './pages';
import type { Row } from './report';
import { countsOf, type Site } from './sites';
import { skip } from './skip';
import { DAY, fillStore } from './store';

/** Twelve a minute: the page shows what has come at each, and up to once a second on a site. */
const STEP_MS = 5_000;
const QUARTER_MS = 15 * 60_000;
const QUARTERS = 4;

export const MEMORY_SETTINGS = {
  stepMs: STEP_MS,
  minutes: (QUARTERS * QUARTER_MS) / 60_000,
  ...DAY,
};

async function heldBy(cdp: CDPSession) {
  // The second one takes what the first has let go of.
  for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
  return { heap: usedSize / 1024 / 1024, nodes, listeners: jsEventListeners };
}

export async function measureMemory(sites: readonly Site[]): Promise<Row[][]> {
  const browser = await startBrowser();
  try {
    const all: Row[][] = [];
    for (const site of sites) {
      const rows: Row[] = [];
      await fillStore(site, DAY);
      const opened = await newPage(browser, site, OVERVIEW);
      await opened.page.clock.install();
      await openPage(opened, OVERVIEW);
      await opened.quiet();
      const heaps: number[] = [];
      for (let quarter = 0; quarter <= QUARTERS; quarter++) {
        if (quarter > 0) await skip(site, opened, STEP_MS, QUARTER_MS);
        await stillShows(opened, OVERVIEW);
        const { heap, nodes, listeners } = await heldBy(opened.cdp);
        heaps.push(heap);
        const what = `Overview, after ${quarter * 15} min`;
        rows.push({ what, measure: 'JavaScript heap', unit: 'MB', values: [heap] });
        rows.push({ what, measure: 'DOM nodes', unit: '', values: [nodes] });
        rows.push({ what, measure: 'event listeners', unit: '', values: [listeners] });
      }
      // The first quarter fills what a page keeps for good: the curves, the journal.
      const slope = ((heaps[QUARTERS] - heaps[1]) / (QUARTERS - 1)) * 4;
      rows.push({
        what: 'Overview, once open 15 min',
        measure: 'JavaScript heap grows by',
        unit: 'MB per hour',
        values: [slope],
      });
      await opened.close();
      await countsOf(site);
      all.push(rows);
    }
    return all;
  } finally {
    await browser.close();
  }
}
