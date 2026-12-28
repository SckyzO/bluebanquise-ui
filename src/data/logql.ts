// The one place that writes LogQL, from the selector and the labels of the site.
import type { LogsConfig } from '../config';
import { LEVEL_NAMES } from './logLevels';
import { escapeRegex, hostFilter, linesOfHost, type LogFilter } from './logQuery';
import { formatMatchers, type AlertMatcher } from './matchers';

/** What the address of one question holds at most: servers refuse longer ones, from 8 KB. */
export const URL_MAX = 6000;
/** How many questions a list of hosts is cut into at most. */
export const PARTS_MAX = 4;
/** The room for the path and the other parameters of a question. */
const URL_REST = 300;
/** The hosts that the query on screen names before the ellipsis. */
const SHOWN_NAMES = 4;

/** The names of the hosts of a group. */
export type HostsOf = (group: string) => readonly string[];

const matcher = (name: string, op: AlertMatcher['op'], value: string): AlertMatcher => ({
  name,
  op,
  value,
});
/** A value in its quotes: the inside of a selector and a filter of LogQL escape it the same way. */
const quote = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`;
const encodedLength = (text: string) => new URLSearchParams({ query: text }).toString().length;

/** The matchers of the site in braces, for the names of the units. */
export const selectorText = (logs: LogsConfig): string => `{${formatMatchers(logs.selector)}}`;

/** What the packs' API services wrote of their actions. */
export function auditQuery({ selector, labels }: LogsConfig): string {
  const packs = matcher(labels.unit, '=~', 'bluebanquise-.*-api');
  return `{${formatMatchers([...selector, packs])}} |= "AUDIT"`;
}

/** The names in runs that fit an address each, in order. `write` gives the query of a run. */
function cut(names: readonly string[], write: (names: readonly string[]) => string): string[] {
  const room = URL_MAX - URL_REST - encodedLength(write([]));
  const runs: string[][] = [];
  let left = 0;
  for (const name of names) {
    const length = encodedLength(quote(`|${escapeRegex(name)}`)) - encodedLength(quote(''));
    if (length > left || runs.length === 0) {
      runs.push([]);
      left = room;
    }
    runs.at(-1)!.push(name);
    left -= length;
  }
  return runs.map((run) => write(run));
}

/**
 * The LogQL of the filters: the selector of the stream, then the line filter, then the levels.
 * `run` has one query, or several for a long list of hosts; none when the filters exclude each
 * other, or when `error` says why. `shown` is for the eye alone: it names a few hosts of a long
 * list. A group is the site's label when it has one, or else the names of its hosts.
 */
export function logQueries(
  q: LogFilter,
  { selector, labels }: LogsConfig,
  hostsOf: HostsOf
): { run: string[]; shown: string; error: string | null } {
  const write = (hosts: AlertMatcher | null) => {
    const matchers = [...selector];
    if (q.group !== '' && labels.group !== null) matchers.push(matcher(labels.group, '=', q.group));
    if (hosts !== null) matchers.push(hosts);
    if (q.unit !== '') matchers.push(matcher(labels.unit, '=', q.unit));
    let query = `{${formatMatchers(matchers)}}`;
    // The page ignores the case of the text, and `|=` would not: a regex with `(?i)` does.
    if (q.contains !== '') query += ` |~ ${quote(`(?i)${escapeRegex(q.contains)}`)}`;
    // A site writes its levels in its own names, and in its own case.
    const names = q.levels.flatMap((level) => LEVEL_NAMES[level]);
    if (names.length > 0) query += ` | ${labels.level}=~${quote(`(?i)${names.join('|')}`)}`;
    return query;
  };
  const single = (hosts: AlertMatcher | null) => {
    const query = write(hosts);
    return { run: [query], shown: query, error: null };
  };

  const host = (op: AlertMatcher['op'], value: string) => matcher(labels.host, op, value);
  if (q.only !== undefined) return single(host('=', q.only));
  const filter = hostFilter(q.host);
  const inGroup = q.group !== '' && labels.group === null ? hostsOf(q.group) : null;
  if (filter === null && inGroup === null) return single(null);
  if (filter !== null && filter.names === null && filter.prefixes.length === 0) {
    return { run: [], shown: write(host('=~', q.host.trim())), error: null };
  }
  const names = inGroup?.filter((name) => filter?.matches(name) ?? true) ?? filter?.names ?? null;
  if (names === null) {
    const prefixes = filter?.prefixes ?? [];
    return single(host('=~', prefixes.map((p) => `${escapeRegex(p)}.*`).join('|')));
  }

  const oneOf = (hosts: readonly string[], more = '') =>
    write(host('=~', hosts.map(escapeRegex).join('|') + more));
  const shown = oneOf(names.slice(0, SHOWN_NAMES), names.length > SHOWN_NAMES ? '|…' : '');
  const run = cut(names, oneOf);
  if (run.length <= PARTS_MAX) return { run, shown, error: null };
  const advice =
    inGroup === null
      ? 'Use a prefix, such as c0.'
      : 'Set logs.labels.group, or filter on a prefix.';
  const error = `This filter names ${names.length} hosts, more than BBUI asks Loki for at once. ${advice}`;
  return { run: [], shown, error };
}

/** Every line of one host, as `exploreUrl` takes it. */
export const hostQuery = (name: string, logs: LogsConfig): string[] =>
  logQueries(linesOfHost(name), logs, () => []).run;
