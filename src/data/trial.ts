// What a probe on a Prometheus query would say, read before it is one: a value for each host, the
// hosts that would fail, and the passes of the last days. The probe compares as this file does.
import { countText } from './clusterSize';
import { hostLabelOf, nameIn, type HostRules } from './hostOf';
import { fold } from './nodeset';
import type { Reach } from './probeTargets';
import type { Side } from './promql';
import type { PromAnyResponse, PromQueryRangeResponse, PromQueryResponse } from './wire';

export type ProbeQuery = { query: string; side: Side; threshold: number };

/** `label` is the one that names the hosts; null when no series is of a chosen one. */
export type TrialNow = { label: string | null; values: ReadonlyMap<string, number> };

/** `points` are the highest value of the hosts, or the lowest; `failed` the passes, by host. */
export type TrialPast = {
  points: [t: number, value: number][];
  failed: ReadonlyMap<string, number>;
};

/** The time between two points of the past, and between two of its passes. */
export const TRIAL_STEP_MS = 30 * 60_000;
export const TRIAL_RANGE_MS = 7 * 24 * 60 * 60_000;

/** The query answers, but not one value for each host: the message is for the reader. */
export class TrialRefused extends Error {
  override name = 'TrialRefused';
}

/** `Number` reads neither `+Inf` nor `-Inf`. */
const valueOf = (sample: string): number => Number(sample.replace(/^([+-]?)Inf$/, '$1Infinity'));

/** `names` are those that two values of a host give it: they differ by their port. */
function severalText(host: string, label: string, names: string[]): string {
  const port = names[0] === names[1] ? null : names.join(' ').match(/:\d+\b/)?.[0];
  // The highest by `instance` would still be one for each port.
  return port
    ? `Several values for ${host}, from several ports. Keep one port, for example with ${label}=~".*${port}".`
    : `Several values for ${host}. Keep one for each host, with max by (${label}) (…).`;
}

/**
 * The value of each of `hosts`. The other hosts refuse nothing: the probe would not run there.
 * `known` are the hosts of the inventory. Throws a `TrialRefused`.
 */
export function readTrial(
  { data }: PromAnyResponse,
  hosts: string[],
  known: { has(name: string): boolean },
  rules: HostRules
): TrialNow {
  if (data.resultType === 'matrix') {
    throw new TrialRefused('This query gives a range. Wrap it, for example in max_over_time(…).');
  }
  if (data.resultType !== 'vector') {
    throw new TrialRefused('No series names a host of the inventory.');
  }
  const chosen = new Set(hosts);
  const labels = new Set<string>();
  const values = new Map<string, number>();
  /** Each host as its series names it, port included. */
  const named = new Map<string, string>();
  let namesOne = data.result.length === 0;
  let several: string | null = null;
  for (const { metric, value } of data.result) {
    const label = hostLabelOf(metric, rules);
    if (label === null) continue;
    const host = nameIn(metric, label);
    if (!chosen.has(host)) {
      namesOne ||= known.has(host);
      continue;
    }
    namesOne = true;
    labels.add(label);
    if (value === undefined) {
      throw new TrialRefused(
        'This query gives histograms. Take a number out of them, for example with histogram_quantile(…).'
      );
    }
    const now = valueOf(value[1]);
    if (Number.isNaN(now)) continue;
    const name = metric[label]!;
    if (values.has(host)) several ??= severalText(host, label, [named.get(host)!, name]);
    values.set(host, now);
    named.set(host, name);
  }
  if (!namesOne) throw new TrialRefused('No series names a host of the inventory.');
  // In the order that the site reads them.
  const [label = null, other] = [...new Set([...rules.labels, ...labels])].filter((name) =>
    labels.has(name)
  );
  if (other !== undefined) {
    throw new TrialRefused(
      `Some series name their host by ${label}, others by ${other}. Keep one label, with max by (${label}) (…).`
    );
  }
  if (several !== null) throw new TrialRefused(several);
  return { label, values };
}

/** The answers to `trialPastQuery`, one for each lot of hosts, as one series. */
export function joinPoints(
  answers: readonly PromQueryRangeResponse[],
  side: Side
): TrialPast['points'] {
  const joined = new Map<number, number>();
  for (const { values } of answers.flatMap((a) => a.data.result)) {
    for (const [seconds, sample] of values) {
      const [t, value] = [Math.round(seconds * 1000), valueOf(sample)];
      if (Number.isNaN(value)) continue;
      const had = joined.get(t) ?? value;
      joined.set(t, side === 'above' ? Math.max(had, value) : Math.min(had, value));
    }
  }
  return [...joined].sort(([a], [b]) => a - b);
}

/** The answer to `trialFailedQuery`. One host may have had several series, one after the other. */
export function countFailed(
  { data }: PromQueryResponse,
  hosts: string[],
  label: string
): TrialPast['failed'] {
  const chosen = new Set(hosts);
  const failed = new Map<string, number>();
  for (const { metric, value } of data.result) {
    const host = nameIn(metric, label);
    if (chosen.has(host)) failed.set(host, (failed.get(host) ?? 0) + valueOf(value[1]));
  }
  return failed;
}

/** `failing` and `missing` are in the order of the hosts chosen. */
export type Verdict = {
  intent: 'success' | 'warning' | 'danger';
  lines: string[];
  failing: string[];
  missing: string[];
};

/** Whether the probe fails: a value equal to the threshold passes. */
const fails = (value: number, { side, threshold }: ProbeQuery): boolean =>
  side === 'above' ? value > threshold : value < threshold;

/** With no unit, which BBUI does not know. */
export function valueText(value: number): string {
  if (!Number.isFinite(value)) return value > 0 ? '+Inf' : '-Inf';
  const size = Math.abs(value);
  if (size !== 0 && (size < 0.001 || size >= 1e15)) return value.toExponential(2);
  // As precise as it takes to tell two temperatures, or two ratios.
  const decimals = size >= 100 ? 0 : size >= 1 ? 1 : 3;
  const [whole, rest] = String(Number(value.toFixed(decimals))).split('.');
  const digits = countText(Number(whole!.replace('-', '')));
  return `${value < 0 ? '-' : ''}${digits}${rest === undefined ? '' : `.${rest}`}`;
}

// A series that is high, or low for what is left, because jobs run.
const USED =
  /load\d|cpu.*(seconds|usage|used|util|busy)|gpu_util|mem\w*(usage|used|active)|fb_used/i;
const LEFT = /cpu.*(seconds|idle)|mem\w*(avail|free)|fb_free/i;
const NOT_USE = /swap|temp|throttl|errors?/i;

/** Whether the query is on a load, the CPU or the memory, and fails on the side that jobs push to. */
function isBusyness({ query, side }: ProbeQuery): boolean {
  // Without the strings and the comments, which may say anything.
  const code = query.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|#.*/g, ' ');
  const names = code.match(/[a-zA-Z_:][\w:]*/g) ?? [];
  // Above, what is left is a use once taken from the whole: `1 - available / total`.
  const isUse = (name: string) => USED.test(name) || (code.includes('-') && LEFT.test(name));
  const said = side === 'above' ? isUse : (name: string) => LEFT.test(name);
  return names.some((name) => said(name) && !NOT_USE.test(name));
}

/**
 * What Slurm would do of the hosts where the probe fails. `drained`: "it", "2 of them"…, null when it
 * drains none that BBUI sees. `unseen`: it may drain them all the same.
 */
export function drainOf(
  failing: string[],
  { drained, missing }: Reach
): { drained: string | null; unseen: boolean } {
  const them = failing.length === 1 ? 'it' : 'them';
  if (drained === null) return { drained: null, unseen: true };
  const byProbe = new Set(drained.hosts);
  const count = failing.filter((host) => byProbe.has(host)).length;
  if (count === failing.length) return { drained: them, unseen: false };
  // A command of the site's own may drain some, and so may that of a host in no host list.
  const unlisted = new Set(missing);
  const isSure = drained.unread.length === 0 && !failing.some((host) => unlisted.has(host));
  if (count > 0) {
    return { drained: `${isSure ? '' : 'at least '}${countText(count)} of them`, unseen: !isSure };
  }
  return { drained: null, unseen: !isSure };
}

/** Said by both trials of a host whose drain BBUI cannot see. */
export const unseenDrain = (failing: string[]): string =>
  `BBUI cannot see whether Slurm would drain ${failing.length === 1 ? 'it' : 'them'}`;

function endOf(failing: string[], reach: Reach): string {
  const { drained, unseen } = drainOf(failing, reach);
  if (drained !== null) return `Slurm would drain ${drained}`;
  if (reach.drained === null) return unseenDrain(failing);
  const go = failing.length === 1 ? 'goes in error' : 'go in error';
  return unseen ? `${go}: ${unseenDrain(failing)}` : go;
}

function busyLine(failing: string[], running: ReadonlySet<string>): string | null {
  const busy = failing.filter((host) => running.has(host)).length;
  if (busy === 0) return null;
  if (busy === failing.length) {
    const start = busy === 1 ? 'It is' : 'They are';
    return `${start} busy, not broken: a high load or a full memory is normal while jobs run.`;
  }
  const run = busy === 1 ? 'runs' : 'run';
  return `${countText(busy)} of them ${run} jobs: a high load or a full memory is normal there.`;
}

/** How many names of a set are written before it is cut. */
export const NAMES_SHOWN = 9;

/** "3 hosts: g[013,020,041]", cut when there are many. */
export function namedHosts(hosts: string[]): string {
  const count = hosts.length === 1 ? '1 host' : `${countText(hosts.length)} hosts`;
  const more = hosts.length - NAMES_SHOWN;
  const names = fold(hosts.slice(0, NAMES_SHOWN));
  return `${count}: ${names}${more > 0 ? ` and ${countText(more)} more` : ''}`;
}

/**
 * What the probe would do now. `running` are the hosts whose `Host.slurm` is `alloc` or `mix`: a
 * live site gives it without its jobs.
 */
export function verdictOf(
  q: ProbeQuery,
  { values }: TrialNow,
  reach: Reach,
  running: ReadonlySet<string>
): Verdict {
  const { hosts } = reach;
  const missing = hosts.filter((host) => !values.has(host));
  const valued = hosts.filter((host) => values.has(host));
  const failing = valued.filter((host) => fails(values.get(host)!, q));
  if (valued.length === 0) {
    const [these, them] = hosts.length === 1 ? ['this host', 'it'] : ['these hosts', 'all of them'];
    const line = `No value for ${these}: the probe would be Not checked on ${them}.`;
    return { intent: 'warning', lines: [line], failing, missing };
  }
  const total = countText(hosts.length);
  const lines: string[] = [];
  if (failing.length === 0) {
    const further = (a: string, b: string) =>
      q.side === 'above' ? values.get(b)! > values.get(a)! : values.get(b)! < values.get(a)!;
    const first = valued.reduce((a, b) => (further(a, b) ? b : a));
    const have = valued.length === 1 ? 'has' : 'have';
    const end = q.side === 'above' ? 'highest' : 'lowest';
    lines.push(
      `No host would fail. ${countText(valued.length)} of ${total} ${have} a value. The ${end} now is ${first}, at ${valueText(values.get(first)!)}.`
    );
  } else {
    const noun = hosts.length === 1 ? 'host' : 'hosts';
    lines.push(
      `${countText(failing.length)} of ${total} ${noun} would fail now, and ${endOf(failing, reach)}.`
    );
    const busy = isBusyness(q) ? busyLine(failing, running) : null;
    if (busy !== null) lines.push(busy);
  }
  if (missing.length > 0) lines.push(`Not checked on ${namedHosts(missing)}.`);
  return { intent: failing.length === 0 ? 'success' : 'danger', lines, failing, missing };
}

/** What the past says, under its chart. `since` is its first day, null when it has all of them. */
export function pastText(
  side: Side,
  hosts: string[],
  failed: TrialPast['failed'],
  since: string | null
): string {
  const end = side === 'above' ? 'highest' : 'lowest';
  const whose =
    hosts.length === 1
      ? `The value of ${hosts[0]}`
      : `The ${end} of the ${countText(hosts.length)} hosts`;
  const when = since === null ? 'over the last 7 days' : `since ${since}`;
  const passes = [...failed.values()].reduce((sum, n) => sum + n, 0);
  let result = 'No pass would have failed.';
  if (passes > 0) {
    const on = failed.size === 1 ? '1 host' : `${countText(failed.size)} hosts`;
    result = `${passes === 1 ? '1 pass' : `${countText(passes)} passes`} would have failed, on ${on}.`;
  }
  return `${whose}, ${when}. ${result}`;
}
