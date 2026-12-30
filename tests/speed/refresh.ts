// The part `refresh`: the work of a page that stays open, and what it asks for, minute by minute. In
// real time: the page shows what has come once a second at most, so a clock that skips would give the
// right questions and the wrong work (skip.ts).
import type { Browser } from '@playwright/test';
import {
  longestTask,
  newPage,
  openPage,
  startBrowser,
  stillShows,
  watchDownloads,
  workOf,
} from './browser';
import { REFRESHED, type PageOf } from './pages';
import { createRows, type Row } from './report';
import { advance, countsOf, wait, type Site } from './sites';
import { DAY, fillStore } from './store';

const RUNS = 2;
/** What a page reads once is over by then. */
const SETTLING_MS = 30_000;
/**
 * The longest period of a read, that of Supervision's hosts, but for the federator's list and the
 * cluster's GPUs, read 10 minutes apart and not seen here (src/live/reads.ts).
 */
const WATCHED_MS = 120_000;
const MINUTES = WATCHED_MS / 60_000;

export const REFRESH_SETTINGS = { runs: RUNS, watchedMs: WATCHED_MS, ...DAY };

const ASKED: [start: string, name: string][] = [
  ['/webui/bbui/relay/alertmanager/', 'Alertmanager'],
  ['/webui/bbui/relay/prometheus/', 'Prometheus'],
  ['/webui/bbui/relay/loki/', 'Loki'],
  ['/webui/bbui/relay/slurmrestd/', 'slurmrestd'],
  ['/webui/bbui/api/', "BBUI's store"],
  ['/webui/supervision/', 'Supervision'],
  ['/webui/operation/', 'Operation'],
  ['/webui/slurm/', 'Slurm'],
];
const askedOf = (path: string) => ASKED.find(([start]) => path.startsWith(start))?.[1] ?? 'files';

type Rows = ReturnType<typeof createRows>;

async function watchPage(browser: Browser, site: Site, of: PageOf, { note }: Rows) {
  const opened = await newPage(browser, site, of);
  await openPage(opened, of);
  await wait(SETTLING_MS);
  const downloaded = await watchDownloads(opened, askedOf);
  for (let run = 0; run < RUNS; run++) {
    downloaded.clear();
    await longestTask(opened);
    const before = await workOf(opened);
    await wait(WATCHED_MS);
    const after = await workOf(opened);
    await stillShows(opened, of);
    note(of.name, 'processor', 'ms per min', (after.all - before.all) / MINUTES);
    note(of.name, 'of which scripts', 'ms per min', (after.script - before.script) / MINUTES);
    note(of.name, 'longest task', 'ms', await longestTask(opened));
    for (const [, name] of ASKED) {
      const { count, sent, whole } = downloaded.get(name) ?? { count: 0, sent: 0, whole: 0 };
      note(of.name, `asks ${name}`, 'per min', count / MINUTES);
      note(of.name, `${name}, as sent`, 'KB per min', sent / MINUTES);
      note(of.name, `${name}, unpacked`, 'KB per min', whole / MINUTES);
    }
  }
  await opened.close();
}

export async function measureRefresh(sites: readonly Site[]): Promise<Row[][]> {
  for (const site of sites) await fillStore(site, DAY);
  const browser = await startBrowser();
  // The sites follow the machine's time, second by second.
  const clock = setInterval(() => sites.forEach((site) => void advance(site, 0)), 1000);
  try {
    // All at once, each in its own process: what counts is processor time.
    const tables = await Promise.all(
      sites.map(async (site) => {
        const rows = REFRESHED.map(createRows);
        await Promise.all(REFRESHED.map((of, i) => watchPage(browser, site, of, rows[i])));
        await countsOf(site);
        return rows.flatMap((page) => page.all());
      })
    );
    return tables.map((rows) => rows.filter(({ values }) => values.some((v) => v > 0)));
  } finally {
    clearInterval(clock);
    await browser.close();
  }
}
