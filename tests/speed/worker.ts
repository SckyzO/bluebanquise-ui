// The part `worker`: what BBUI's worker costs the server while nobody but one reader asks. It reads the
// packs in the process that answers the pages. BBUI has its account here, which the other parts leave
// out: the site is on the machine's time, second by second, as BBUI is.
import { API, claimNodes, CLAIMED, cpuMs, memoryMb, must, row, wait } from './bbui';
import type { Row } from './report';
import { advance, countsOf, type Site } from './sites';

const WATCHED_MS = 60_000;
const ASK_EVERY_MS = 100;
/** The worker reads the packs 30 s apart: its first rounds are over (server/worker/worker.ts). */
const SETTLED_MS = 25_000;

export const WORKER_SETTINGS = { watchedMs: WATCHED_MS, everyMs: ASK_EVERY_MS, claimed: CLAIMED };

async function measureSite(site: Site): Promise<Row[]> {
  await claimNodes(site);
  const clock = setInterval(() => void advance(site, 0), 1000);
  try {
    await wait(SETTLED_MS);
    await countsOf(site);
    const taken: number[] = [];
    const start = performance.now();
    const before = cpuMs();
    while (performance.now() - start < WATCHED_MS) {
      taken.push((await must(site.bbui, { path: `${API}/me` })).ms);
      await wait(ASK_EVERY_MS);
    }
    const minutes = (performance.now() - start) / 60_000;
    const cpu = cpuMs() - before;
    const requests = Object.entries(await countsOf(site))
      .filter(([name]) => name.startsWith('pack '))
      .reduce((sum, [, count]) => sum + count.requests, 0);
    if (requests === 0) throw new Error('The worker read no pack: is its account there?');
    return [
      row('BBUI, its worker on', 'processor, the questions below included', 'ms per min', [
        cpu / minutes,
      ]),
      row('BBUI, its worker on', 'reads of the packs', 'per min', [requests / minutes]),
      row('Who is logged in', 'alone, meanwhile', 'ms', taken),
      row('Who is logged in', 'the longest', 'ms', [Math.max(...taken)]),
      row('BBUI, its worker on', 'memory at most', 'MB', [memoryMb('VmHWM')]),
    ];
  } finally {
    clearInterval(clock);
  }
}

export async function measureWorker(sites: readonly Site[]): Promise<Row[][]> {
  const all: Row[][] = [];
  for (const site of sites) all.push(await measureSite(site));
  return all;
}
