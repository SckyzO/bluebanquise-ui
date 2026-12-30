// `make measure-speed` runs this in a container beside the sites it measures (speed.sh): one part, at
// one size or at both. It prints a table for each size, and keeps the figures in $SPEED_RESULTS.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';
import { join } from 'node:path';
import { LOAD_SETTINGS, measureLoad } from './load';
import { measureMemory, MEMORY_SETTINGS } from './memory';
import { measureRefresh, REFRESH_SETTINGS } from './refresh';
import { measureServer, SERVER_SETTINGS } from './server';
import {
  cannotCompare,
  medianOf,
  PARTS,
  tableOf,
  type Part,
  type Result,
  type Row,
  type Size,
} from './report';
import { ready, sites, type Site } from './sites';
import { measureWorker, WORKER_SETTINGS } from './worker';

type Measure = {
  settings: Result['settings'];
  /** The rows of each site, in the order of `sites`. */
  run(sites: readonly Site[]): Promise<Row[][]>;
};

const measured = sites();

const MEASURES: Record<Part, Measure> = {
  load: { settings: LOAD_SETTINGS, run: measureLoad },
  // It watches the pages of every size at once: with one size, they have the browser to themselves.
  refresh: { settings: { ...REFRESH_SETTINGS, sizes: measured.length }, run: measureRefresh },
  memory: { settings: MEMORY_SETTINGS, run: measureMemory },
  server: { settings: SERVER_SETTINGS, run: measureServer },
  worker: { settings: WORKER_SETTINGS, run: measureWorker },
};

const env = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
};

/** The time of a computation that is always the same, ms: it grows when the machine is taken. */
function loopMs(): number {
  const times = Array.from({ length: 9 }, () => {
    const start = performance.now();
    let x = 1;
    for (let i = 0; i < 60_000_000; i++) x = Math.imul(x ^ i, 0x9e3779b1);
    // Read, or the loop would be left out.
    return x === 0.5 ? 0 : performance.now() - start;
  });
  return medianOf(times);
}

const availableMb = () =>
  Math.round(
    Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'))![1]) / 1024
  );

const part = env('SPEED_PART') as Part;
if (!PARTS.includes(part)) throw new Error(`SPEED_PART must be one of ${PARTS.join(', ')}`);
const folder = env('SPEED_RESULTS');
const against = process.env.SPEED_AGAINST ?? '';
const fileOf = (base: string, size: Size) => join(base, `${part}-${size}.json`);

/** The kept run of this size, or null: said when it cannot be read or compared. */
function keptRun(result: Result): Result | null {
  if (against === '') return null;
  const file = fileOf(against, result.size);
  let was: Result;
  try {
    was = JSON.parse(readFileSync(file, 'utf8')) as Result;
  } catch (error) {
    console.log(`No comparison: ${file} cannot be read (${(error as Error).message})`);
    return null;
  }
  const why = cannotCompare(result, was);
  if (why !== null) console.log(`No comparison with ${file}: ${why}`);
  return why === null ? was : null;
}

await Promise.all(measured.map(ready));
const { settings, run } = MEASURES[part];
const machine = {
  cores: availableParallelism(),
  freeMb: availableMb(),
  containers: Number(env('SPEED_CONTAINERS')),
};
const [loadBefore, loopBefore] = [loadavg()[0], loopMs()];
const rows = await run(measured);
const [loopAfter, loadAfter] = [loopMs(), loadavg()[0]];

mkdirSync(folder, { recursive: true });
measured.forEach(({ size }, i) => {
  const result: Result = {
    part,
    size,
    commit: env('SPEED_COMMIT'),
    settings,
    machine: { ...machine, load: [loadBefore, loadAfter], loopMs: [loopBefore, loopAfter] },
    rows: rows[i],
  };
  console.log(tableOf(result, keptRun(result) ?? undefined));
  writeFileSync(fileOf(folder, size), `${JSON.stringify(result, null, 1)}\n`);
});
