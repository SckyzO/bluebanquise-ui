// The part `load`: how long a page takes to show its data, with an empty cache.
import type { Browser } from '@playwright/test';
import { longestTask, newPage, openPage, startBrowser, watchDownloads, workOf } from './browser';
import { DAY, fillStore } from './store';
import { LOADED, OVERVIEW, type PageOf } from './pages';
import { createRows, type Row } from './report';
import { advance, countsOf, type Site } from './sites';

const RUNS = 5;
/** Nothing on its way for 1.2 s: the page draws what came last up to a second later. */
const AT_REST = 60;

export const LOAD_SETTINGS = { runs: RUNS, ...DAY };

const kindOf = (path: string) =>
  /^\/webui\/bbui\/(?!relay\/|api\/)/.test(path) ? 'files' : 'reads';

async function loadOnce(browser: Browser, site: Site, of: PageOf) {
  // The world is at the hour, and its answers are ready.
  await advance(site, 0);
  const opened = await newPage(browser, site, of);
  try {
    const downloaded = await watchDownloads(opened, kindOf);
    const shown = await openPage(opened, of);
    await opened.quiet(AT_REST);
    return { shown, longest: await longestTask(opened), work: await workOf(opened), downloaded };
  } finally {
    await opened.close();
  }
}

export async function measureLoad(sites: readonly Site[]): Promise<Row[][]> {
  for (const site of sites) await fillStore(site, DAY);
  const browser = await startBrowser();
  const tables = sites.map(createRows);
  try {
    // The first turn warms the servers up, and is not counted.
    for (let run = 0; run <= RUNS; run++) {
      for (const of of LOADED) {
        for (const [i, site] of sites.entries()) {
          const { shown, longest, work, downloaded } = await loadOnce(browser, site, of);
          if (run === 0) continue;
          const { note } = tables[i];
          note(of.name, 'its data on screen', 'ms', shown);
          note(of.name, 'longest task', 'ms', longest);
          note(of.name, 'processor until at rest', 'ms', work.all);
          note(of.name, 'of which scripts', 'ms', work.script);
          if (of !== OVERVIEW) continue;
          for (const [kind, { count, sent, whole }] of downloaded) {
            note(of.name, `${kind} asked for`, '', count);
            note(of.name, `${kind}, as sent`, 'KB', sent);
            note(of.name, `${kind}, unpacked`, 'KB', whole);
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  for (const site of sites) await countsOf(site);
  return tables.map((rows) => rows.all());
}
