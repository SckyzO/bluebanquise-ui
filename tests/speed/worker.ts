// The part `worker`: what BBUI's worker costs the server while nobody but one reader asks. It reads the
// packs in the process that answers the pages. BBUI has its account here, which the other parts leave
// out, and the site is on the machine's time, second by second.
import { API, must } from './ask';
import { cpuMs, memoryMb } from './bbui';
import { createRows, type Row } from './report';
import { advance, countsOf, wait, type Counts, type Site } from './sites';
import { DAY, fillStore } from './store';

/** From one round of reads to the next (server/worker/worker.ts), and how many are watched. */
const ROUND_MS = 30_000;
const ROUNDS = 3;
const ASK_EVERY_MS = 100;
/** A round has read all it reads by then. */
const ROUND_TAKES_MS = 5_000;
/** The first round reads less: it does not know yet which nodes to ask about. */
const WHOLE_ROUND = 5;
const SETTLING_MS = 150_000;

export const WORKER_SETTINGS = { rounds: ROUNDS, everyMs: ASK_EVERY_MS, ...DAY };

const packReads = (counts: Counts) =>
  Object.entries(counts)
    .filter(([name]) => name.startsWith('pack '))
    .reduce((sum, [, count]) => sum + count, 0);

/** Resolves a little after a whole round: the next one is far. */
async function afterWholeRound(site: Site) {
  // What filled the store read the packs too.
  await countsOf(site);
  const end = performance.now() + SETTLING_MS;
  while (performance.now() < end) {
    if (packReads(await countsOf(site)) === 0) {
      await wait(200);
      continue;
    }
    // This round may be seen by half: the next one is counted whole.
    await wait(ROUND_TAKES_MS);
    await countsOf(site);
    await wait(ROUND_MS);
    if (packReads(await countsOf(site)) >= WHOLE_ROUND) return;
  }
  throw new Error('No whole round of the worker: is its account there?');
}

async function measureSite(site: Site): Promise<Row[]> {
  const { note, all } = createRows();
  await fillStore(site, DAY);
  const clock = setInterval(() => void advance(site, 0), 1000);
  try {
    await afterWholeRound(site);
    for (let round = 0; round < ROUNDS; round++) {
      const start = performance.now();
      const before = cpuMs();
      let longest = 0;
      while (performance.now() - start < ROUND_MS) {
        const { ms } = await must(site.bbui, { path: `${API}/me` });
        note('Who is logged in', 'alone, meanwhile', 'ms', ms);
        longest = Math.max(longest, ms);
        await wait(ASK_EVERY_MS);
      }
      const minutes = (performance.now() - start) / 60_000;
      note('Who is logged in', 'the longest of a round', 'ms', longest);
      note(
        'BBUI, its worker on',
        'processor, these questions included',
        'ms per min',
        (cpuMs() - before) / minutes
      );
      const reads = packReads(await countsOf(site));
      if (reads < WHOLE_ROUND) throw new Error(`A round of the worker made ${reads} reads`);
      note('BBUI, its worker on', 'reads of the packs', 'a round', reads);
    }
    note('BBUI, its worker on', 'memory at most', 'MB', memoryMb('VmHWM'));
    return all();
  } finally {
    clearInterval(clock);
  }
}

export async function measureWorker(sites: readonly Site[]): Promise<Row[][]> {
  const all: Row[][] = [];
  for (const site of sites) all.push(await measureSite(site));
  return all;
}
