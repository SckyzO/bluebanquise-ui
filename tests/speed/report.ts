// What a run of `make measure-speed` keeps, and the table it prints: alone, or beside a kept run.
export const PARTS = ['load', 'refresh', 'memory', 'server', 'worker'] as const;
export type Part = (typeof PARTS)[number];
export const SIZES = [488, 10000] as const;
export type Size = (typeof SIZES)[number];

export type Row = {
  /** A page, or a request. */
  what: string;
  measure: string;
  unit: string;
  /** One for each run. */
  values: number[];
};

/** The rows of a site, which each run adds its values to. */
export function createRows() {
  const rows = new Map<string, Row>();
  return {
    note(what: string, measure: string, unit: string, value: number) {
      const key = `${what}|${measure}`;
      const row = rows.get(key) ?? { what, measure, unit, values: [] };
      row.values.push(value);
      rows.set(key, row);
    },
    all: (): Row[] => [...rows.values()],
  };
}

export type Machine = {
  cores: number;
  /** The load average, before and after. */
  load: [number, number];
  /** What was available before, in MB. */
  freeMb: number;
  /** How many containers ran before, those of the run left out. */
  containers: number;
  /** The same computation timed before and after. */
  loopMs: [number, number];
};

export type Result = {
  part: Part;
  size: Size;
  commit: string;
  /** What the run was made with: two runs that differ here did not measure the same thing. */
  settings: Record<string, string | number>;
  machine: Machine;
  rows: Row[];
};

const BUSY_PERCENT = 10;
/** From this many runs on, the 95th percentile says more than the highest. */
const P95_FROM = 20;

/** Whether something else took the machine meanwhile: the figures are not worth keeping. */
export function isBusy({ loopMs: [before, after] }: Machine): boolean {
  return Math.abs(after - before) / Math.min(before, after) > BUSY_PERCENT / 100;
}

export function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return (sorted[Math.ceil(mid) - 1] + sorted[Math.floor(mid)]) / 2;
}

const p95Of = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];

/** Three figures that mean something, or the whole number. */
const short = (value: number) =>
  String(Math.abs(value) >= 100 ? Math.round(value) : Number(value.toPrecision(3)));

const spreadOf = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

function spreadText(values: readonly number[]): string {
  if (values.length < 2) return '';
  const range = `${short(Math.min(...values))} to ${short(Math.max(...values))}`;
  return values.length < P95_FROM ? range : `${range}, p95 ${short(p95Of(values))}`;
}

function changeText({ values }: Row, was: Row): string {
  const before = medianOf(was.values);
  const change = medianOf(values) - before;
  if (Math.abs(change) <= Math.max(spreadOf(values), spreadOf(was.values))) {
    return 'within the spread';
  }
  if (before === 0) return 'from nothing';
  const percent = Math.round((change / before) * 100);
  return `${percent > 0 ? '+' : ''}${percent} %`;
}

/** Why `was` cannot stand beside `result`, or null. */
export function cannotCompare(result: Result, was: Result): string | null {
  const settings = (r: Result) => JSON.stringify(Object.entries(r.settings).sort());
  const differ = [
    ['part', result.part, was.part],
    ['size', result.size, was.size],
    ['settings', settings(result), settings(was)],
    ['number of cores', result.machine.cores, was.machine.cores],
  ].find(([, now, before]) => now !== before);
  return differ
    ? `not the same ${differ[0]}: ${differ[1]}, and ${differ[2]} in the kept run`
    : null;
}

/** Columns as wide as their longest cell. */
function align(lines: readonly string[][]): string[] {
  const widths: number[] = [];
  for (const line of lines) {
    line.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)));
  }
  return lines.map((line) =>
    line
      .map((cell, i) => cell.padEnd(widths[i]))
      .join('  ')
      .trimEnd()
  );
}

/** The table of a run, beside `was` when there is one: the caller has checked that they compare. */
export function tableOf(result: Result, was?: Result): string {
  const { part, size, commit, machine, rows } = result;
  const lines = rows.map((row) => {
    const { what, measure, unit, values } = row;
    const cells = [what, measure, `${short(medianOf(values))} ${unit}`, spreadText(values)];
    if (was === undefined) return cells;
    const kept = was.rows.find((r) => r.what === what && r.measure === measure);
    if (kept === undefined) return [...cells, 'was not measured'];
    return [...cells, `was ${short(medianOf(kept.values))} ${unit}`, changeText(row, kept)];
  });
  const { load, cores, freeMb, containers, loopMs } = machine;
  return [
    `${part}, ${size} hosts, ${commit}${was === undefined ? '' : `, beside ${was.commit}`}`,
    `load ${load.map(short).join(' then ')} on ${cores} cores, ${freeMb} MB available, ${containers} other containers, loop ${loopMs.map(short).join(' then ')} ms`,
    ...(isBusy(machine)
      ? ['The machine was busy: run this part again, its figures are worth nothing']
      : []),
    '',
    ...align(lines),
    '',
  ].join('\n');
}
