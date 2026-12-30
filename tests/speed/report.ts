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
/**
 * What two runs of the same code differ by, each with values close to one another: a change under
 * either of these says nothing. In percent, then in the unit. A count has none.
 */
const LEAST: [unit: RegExp, percent: number, change: number][] = [
  [/^(?:ms|MB)\b/, 10, 0.5],
  // The figures in the answers change, and so does what they weigh.
  [/^KB\b/, 3, 0],
];
/** From this many runs on, the 95th percentile says more than the highest. */
const P95_FROM = 20;

/** Whether the same computation took other times: something else had the machine at one of them. */
const isApart = (loops: readonly number[]) =>
  Math.max(...loops) / Math.min(...loops) > 1 + BUSY_PERCENT / 100;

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

/** How far the runs of one side are apart: in a long series, the half in the middle of it. */
function spreadOf(values: readonly number[]): number {
  if (values.length < P95_FROM) return Math.max(...values) - Math.min(...values);
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(values.length * 0.75)] - sorted[Math.floor(values.length * 0.25)];
}

function spreadText(values: readonly number[]): string {
  if (values.length < 2) return '';
  const range = `${short(Math.min(...values))} to ${short(Math.max(...values))}`;
  return values.length < P95_FROM ? range : `${range}, p95 ${short(p95Of(values))}`;
}

function changeText({ values, unit }: Row, was: Row): string {
  const before = medianOf(was.values);
  const change = medianOf(values) - before;
  // One figure says nothing of how much it moves by itself.
  const once = Math.min(values.length, was.values.length) === 1 ? ', measured once' : '';
  if (change === 0) return 'the same';
  if (once === '' && Math.abs(change) <= Math.max(spreadOf(values), spreadOf(was.values))) {
    return 'within the spread';
  }
  if (before === 0) return `from nothing${once}`;
  const percent = (change / Math.abs(before)) * 100;
  const small = LEAST.some(
    ([of, leastPercent, leastChange]) =>
      of.test(unit) && (Math.abs(percent) < leastPercent || Math.abs(change) < leastChange)
  );
  const text = `${percent > 0 ? '+' : ''}${Math.round(percent)} %${once}`;
  return small ? `${text}, too small to count` : text;
}

/** What is known of a run before it measures. */
export type Head = Pick<Result, 'part' | 'size' | 'settings'> & {
  machine: Pick<Machine, 'cores'>;
};

/** Why `was` cannot stand beside `result`, or null. */
export function cannotCompare(result: Head, was: Head): string | null {
  const settings = (r: Head) => JSON.stringify(Object.entries(r.settings).sort());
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
  const gone = (was?.rows ?? [])
    .filter((row) => !rows.some((r) => r.what === row.what && r.measure === row.measure))
    .map(({ what, measure, unit, values }) => [
      what,
      measure,
      'none now',
      '',
      `was ${short(medianOf(values))} ${unit}`,
    ]);
  const { load, cores, freeMb, containers, loopMs } = machine;
  return [
    `${part}, ${size} hosts, ${commit}${was === undefined ? '' : `, beside ${was.commit}`}`,
    `load ${load.map(short).join(' then ')} on ${cores} cores, ${freeMb} MB available, ${containers} other containers, loop ${loopMs.map(short).join(' then ')} ms`,
    ...(isApart(loopMs)
      ? ['The machine was busy: run this part again, its figures are worth nothing']
      : was !== undefined && isApart([...loopMs, ...was.machine.loopMs])
        ? ['The machine was busier in one of the two runs: they do not compare']
        : []),
    '',
    ...align([...lines, ...gone]),
    '',
  ].join('\n');
}
