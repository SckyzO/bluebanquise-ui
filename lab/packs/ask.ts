// Sends every case to the real pack and to the lab, and writes what each gave to dist-lab/packs/.
// Run by lab/packs/packs.sh in the runner's container; report.ts compares.
import { writeFileSync } from 'node:fs';
import { Client } from './client.ts';
import { SITUATIONS } from './cases/supervision.ts';
import type { Run, Side } from './seen.ts';

const RESULTS = 'dist-lab/packs';
// Never mg1, which is the packs on one network and the site on the other.
const URLS = {
  real: { base: 'http://packs/webui/supervision', exporter: 'http://packs:9810/metrics' },
  lab: { base: 'http://apache/webui/supervision', exporter: 'http://site:9810/metrics' },
};

/** One side, its situations in order. A failure stops it, and keeps what it has seen. */
async function ask(side: Side): Promise<Run> {
  const client = new Client(side, URLS[side]);
  let failure: string | null = null;
  let doing = '';
  try {
    for (const { name, first = [], reads, cases = [], ...sides } of SITUATIONS) {
      const { host, prepare } = sides[side];
      doing = `preparing ${name}`;
      await prepare(client);
      doing = `asking ${name}`;
      for (const one of first) await client.run(`${name}/${one.name}`, host, one.step);
      if (reads !== false) await client.read(name, host, reads);
      for (const one of cases) await client.run(`${name}/${one.name}`, host, one.step);
    }
  } catch (error) {
    failure = `${doing}: ${(error as Error).message}`;
    console.error(`${side}:`, error);
  }
  return { pack: 'supervision', side, seen: client.seen, failure };
}

const start = Date.now();
const runs = await Promise.all([ask('real'), ask('lab')]);
for (const run of runs) {
  writeFileSync(`${RESULTS}/${run.side}.json`, `${JSON.stringify(run, null, 2)}\n`);
}
console.log(`lab-packs: asked both sides in ${Math.round((Date.now() - start) / 1000)} s`);
if (runs.some((run) => run.failure !== null)) process.exitCode = 1;
