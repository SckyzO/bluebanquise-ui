// The part `refresh`: the work of a page that stays open, and what it asks for, minute by minute.
import type { Browser } from '@playwright/test';
import { longestTask, newPage, openPage, startBrowser, workOf } from './browser';
import { REFRESHED, type PageOf } from './pages';
import type { Row } from './report';
import { countsOf, type Site } from './sites';
import { skip } from './skip';

const RUNS = 3;
const STEP_MS = 5_000;
/** What a page reads once, and what the first answers bring, is over by then. */
const SETTLING_MS = 60_000;
const WATCHED_MS = 120_000;
const MINUTES = WATCHED_MS / 60_000;

export const REFRESH_SETTINGS = { runs: RUNS, stepMs: STEP_MS, watchedMs: WATCHED_MS };

const ASKED: Record<string, string> = {
  'bbui relay alertmanager': 'Alertmanager',
  'bbui relay prometheus': 'Prometheus',
  'bbui relay loki': 'Loki',
  'bbui relay slurmrestd': 'slurmrestd',
  'bbui store': "BBUI's store",
  'pack cluster': 'the federator',
  'pack supervision': 'Supervision',
  'pack operation': 'Operation',
  'pack slurm': 'Slurm',
};

async function refreshOnce(browser: Browser, site: Site, of: PageOf) {
  const opened = await newPage(browser, site, of);
  try {
    await opened.page.clock.install();
    await openPage(opened, of);
    await opened.quiet();
    await skip(site, opened, STEP_MS, SETTLING_MS / STEP_MS);
    await countsOf(site);
    await longestTask(opened);
    const before = await workOf(opened);
    await skip(site, opened, STEP_MS, WATCHED_MS / STEP_MS);
    const after = await workOf(opened);
    return {
      all: (after.all - before.all) / MINUTES,
      script: (after.script - before.script) / MINUTES,
      longest: await longestTask(opened),
      counts: await countsOf(site),
    };
  } finally {
    await opened.close();
  }
}

export async function measureRefresh(sites: readonly Site[]): Promise<Row[][]> {
  const browser = await startBrowser();
  const all = sites.map((): Map<string, Row> => new Map());
  const note = (i: number, what: string, measure: string, unit: string, value: number) => {
    const key = `${what} ${measure}`;
    const row = all[i].get(key) ?? { what, measure, unit, values: [] };
    row.values.push(value);
    all[i].set(key, row);
  };
  try {
    for (let run = 0; run <= RUNS; run++) {
      for (const of of REFRESHED) {
        for (const [i, site] of sites.entries()) {
          const { all: work, script, longest, counts } = await refreshOnce(browser, site, of);
          if (run === 0) continue;
          note(i, of.name, 'work', 'ms per min', work);
          note(i, of.name, 'of which scripts', 'ms per min', script);
          note(i, of.name, 'longest task', 'ms', longest);
          for (const [asked, name] of Object.entries(ASKED)) {
            const { requests, bytes } = counts[asked] ?? { requests: 0, bytes: 0 };
            note(i, of.name, `asks ${name}`, 'per min', requests / MINUTES);
            note(i, of.name, `gets from ${name}`, 'KB per min', bytes / 1024 / MINUTES);
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  return all.map((rows) => [...rows.values()].filter(({ values }) => values.some((v) => v > 0)));
}
