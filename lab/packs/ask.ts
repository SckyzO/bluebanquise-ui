// Sends every case of every pack to the real packs and to the lab, and writes what each gave to
// dist-lab/packs/. Run by lab/packs/packs.sh in the runner's container; report.ts compares.
import { writeFileSync } from 'node:fs';
import { askAll } from './cases/situation.ts';
import { PACKS } from './registry.ts';

const RESULTS = 'dist-lab/packs';

const start = Date.now();
const runs = (await Promise.all([askAll(PACKS, 'real'), askAll(PACKS, 'lab')])).flat();
for (const run of runs) {
  writeFileSync(`${RESULTS}/${run.pack}.${run.side}.json`, `${JSON.stringify(run, null, 2)}\n`);
}
console.log(`lab-packs: asked both sides in ${Math.round((Date.now() - start) / 1000)} s`);
if (runs.some((run) => run.failure !== null)) process.exitCode = 1;
