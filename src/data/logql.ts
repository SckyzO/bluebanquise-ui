// The one place that writes LogQL, from the selector and the labels of the site.
import type { LogsConfig } from '../config';
import { LEVEL_NAMES } from './logLevels';
import { escapeRegex, hostFilter, linesOfHost, type LogFilter } from './logQuery';
import { formatMatchers, type AlertMatcher } from './matchers';
import type { InventoryHost } from './model';

/** What the address of one question holds at most: servers refuse longer ones, from 8 KB. */
export const URL_MAX = 6000;
/** How many questions a list of hosts is cut into at most. */
export const PARTS_MAX = 4;
/** The room for the path, the other parameters of a question, and what `countOf` writes around it. */
const URL_REST = 300;
/** The names or prefixes that the query on screen has before the ellipsis. */
const SHOWN_NAMES = 4;

/** The names of the hosts of a group, and of a rack. */
export interface HostsOf {
  group(name: string): readonly string[];
  rack(name: string): readonly string[];
}

export const hostsOfIn = (
  hosts: readonly Pick<InventoryHost, 'name' | 'group' | 'rack'>[]
): HostsOf => {
  const named = (where: (h: (typeof hosts)[number]) => boolean) =>
    hosts.filter(where).map((h) => h.name);
  return {
    group: (name) => named((h) => h.group === name),
    rack: (name) => named((h) => h.rack === name),
  };
};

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

/** The prefixes that no other one covers, once each: `c0` has the hosts of `c01`. */
function widest(prefixes: readonly string[]): string[] {
  const kept = new Set<string>();
  let last: string | null = null;
  // Sorted, a prefix comes just before those it covers.
  for (const prefix of [...prefixes].sort()) {
    if (last !== null && prefix.startsWith(last)) continue;
    kept.add(prefix);
    last = prefix;
  }
  return [...new Set(prefixes)].filter((prefix) => kept.has(prefix));
}

/** The patterns in runs that fit an address each, in order. `write` gives the query of a run. */
function cut(patterns: readonly string[], write: (run: readonly string[]) => string): string[] {
  const room = URL_MAX - URL_REST - encodedLength(write([]));
  const runs: string[][] = [];
  let left = 0;
  for (const pattern of patterns) {
    const length = encodedLength(quote(`|${pattern}`)) - encodedLength(quote(''));
    if (length > left || runs.length === 0) {
      runs.push([]);
      left = room;
    }
    runs.at(-1)!.push(pattern);
    left -= length;
  }
  return runs.map((run) => write(run));
}

/**
 * The hosts of the rack to name, those of the group alone. With `labelled` the site has a label that
 * says the group: the whole rack then, but none when the two share no host.
 */
function inRack(
  { rack, group }: LogFilter,
  hostsOf: HostsOf,
  labelled: boolean
): readonly string[] {
  const hosts = hostsOf.rack(rack);
  if (group === '') return hosts;
  const grouped = new Set(hostsOf.group(group));
  const both = hosts.filter((name) => grouped.has(name));
  return labelled && both.length > 0 ? hosts : both;
}

/**
 * The LogQL of the filters: the selector of the stream, then the line filter, then the levels.
 * `run` has one query, or several for a long list of names or prefixes, with no line in two of
 * them; none when no host is left, or when `error` says why. `shown` is for the eye alone: it has
 * the first few of a long list, and is null when no host is left, since an empty list of names
 * means the lines with no host to Loki. A group is the site's label when it has one, or else the
 * names of its hosts. A rack is the names of its hosts; with a group that has none of them, nothing
 * is asked.
 */
export function logQueries(
  q: LogFilter,
  { selector, labels }: LogsConfig,
  hostsOf: HostsOf
): { run: string[]; shown: string | null; error: { title: string; text: string } | null } {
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
  const inGroup = q.group !== '' && labels.group === null ? hostsOf.group(q.group) : null;
  const members = q.rack === '' ? inGroup : inRack(q, hostsOf, labels.group !== null);
  if (filter === null && members === null) return single(null);
  if (filter !== null && filter.names === null && filter.prefixes.length === 0) {
    return { run: [], shown: write(host('=~', q.host.trim())), error: null };
  }
  const names = members?.filter((name) => filter?.matches(name) ?? true) ?? filter?.names ?? null;
  const patterns =
    names?.map(escapeRegex) ?? widest(filter?.prefixes ?? []).map((p) => `${escapeRegex(p)}.*`);
  if (patterns.length === 0) return { run: [], shown: null, error: null };

  const oneOf = (some: readonly string[], more = '') => write(host('=~', some.join('|') + more));
  const shown = oneOf(patterns.slice(0, SHOWN_NAMES), patterns.length > SHOWN_NAMES ? '|…' : '');
  const run = cut(patterns, oneOf);
  if (run.length <= PARTS_MAX) return { run, shown, error: null };
  const [title, what, advice] =
    names === null
      ? [
          'Too many prefixes',
          `has ${patterns.length} prefixes`,
          'Use fewer, or shorter ones, such as c0.',
        ]
      : [
          'Too many hosts',
          `names ${patterns.length} hosts`,
          inGroup === null || q.rack !== ''
            ? 'Use a prefix, such as c0.'
            : 'Set logs.labels.group, or filter on a prefix.',
        ];
  const text = `This filter ${what}, more than BBUI asks Loki for at once. ${advice}`;
  return { run: [], shown, error: { title, text } };
}

/**
 * The lines of a query counted by level, as the site names its levels, over `range`, a duration of
 * Loki.
 */
export const countOf = (query: string, { labels }: LogsConfig, range: string) =>
  `sum by (${labels.level}) (count_over_time(${query}[${range}]))`;

/** Every line of one host, as `exploreUrl` takes it. */
export const hostQuery = (name: string, logs: LogsConfig): string[] =>
  logQueries(linesOfHost(name), logs, { group: () => [], rack: () => [] }).run;
