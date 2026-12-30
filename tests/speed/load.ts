// The part `load`: how long a page takes to show its data, with an empty cache.
import type { Browser } from '@playwright/test';
import { longestTask, newPage, openPage, startBrowser, workOf, type Opened } from './browser';
import { LOADED, OVERVIEW, type PageOf } from './pages';
import type { Row } from './report';
import { advance, countsOf, type Site } from './sites';

const RUNS = 5;
/** 200 ms with nothing on its way. */
const AT_REST = 10;

export const LOAD_SETTINGS = { runs: RUNS };

/** What the page downloads, in KB: its own files, and the answers it reads. */
type Downloaded = { files: Bytes; reads: Bytes };
type Bytes = { count: number; sent: number; whole: number };

async function watchDownloads({ cdp }: Opened): Promise<Downloaded> {
  const nothing = (): Bytes => ({ count: 0, sent: 0, whole: 0 });
  const downloaded = { files: nothing(), reads: nothing() };
  const kinds = new Map<string, Bytes>();
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
    const { pathname } = new URL(request.url);
    const isFile =
      pathname.startsWith('/webui/bbui/') && !/^\/webui\/bbui\/(?:relay|api)\//.test(pathname);
    kinds.set(requestId, isFile ? downloaded.files : downloaded.reads);
  });
  cdp.on('Network.dataReceived', ({ requestId, dataLength }) => {
    const kind = kinds.get(requestId);
    if (kind !== undefined) kind.whole += dataLength / 1024;
  });
  cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    const kind = kinds.get(requestId);
    if (kind === undefined) return;
    kind.count += 1;
    kind.sent += encodedDataLength / 1024;
  });
  return downloaded;
}

async function loadOnce(browser: Browser, site: Site, of: PageOf) {
  // The world is at the hour, and its answers are ready.
  await advance(site, 0);
  const opened = await newPage(browser, site, of);
  try {
    const downloaded = await watchDownloads(opened);
    const shown = await openPage(opened, of);
    await opened.quiet(AT_REST);
    return { shown, longest: await longestTask(opened), work: await workOf(opened), downloaded };
  } finally {
    await opened.close();
  }
}

export async function measureLoad(sites: readonly Site[]): Promise<Row[][]> {
  const browser = await startBrowser();
  const all = sites.map((): Map<string, Row> => new Map());
  const note = (i: number, what: string, measure: string, unit: string, value: number) => {
    const key = `${what} ${measure}`;
    const row = all[i].get(key) ?? { what, measure, unit, values: [] };
    row.values.push(value);
    all[i].set(key, row);
  };
  try {
    // The first turn warms the servers up, and is not counted.
    for (let run = 0; run <= RUNS; run++) {
      for (const of of LOADED) {
        for (const [i, site] of sites.entries()) {
          const { shown, longest, work, downloaded } = await loadOnce(browser, site, of);
          if (run === 0) continue;
          note(i, of.name, 'its data on screen', 'ms', shown);
          note(i, of.name, 'longest task', 'ms', longest);
          note(i, of.name, 'work until at rest', 'ms', work.all);
          note(i, of.name, 'of which scripts', 'ms', work.script);
          if (of !== OVERVIEW) continue;
          for (const [kind, { count, sent, whole }] of Object.entries(downloaded)) {
            note(i, of.name, `${kind} asked for`, '', count);
            note(i, of.name, `${kind}, as sent`, 'KB', sent);
            note(i, of.name, `${kind}, unpacked`, 'KB', whole);
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  for (const site of sites) await countsOf(site);
  return all.map((rows) => [...rows.values()]);
}
