// The LogQL of the Logs page: shown read-only under the filters, and carried by the Explore link.
import type { Config } from '../config';
import { expand, NodesetError } from '../data/nodeset';

/** What the Logs filters say. A part left out, or empty, does not filter. */
interface LogQuery {
  /** Host name prefixes separated by commas (`g04, io`), or a node set (`c[001-016]`). */
  host?: string;
  /** Function group, as the `fn` label of the stream. */
  group?: string;
  unit?: string;
  /** Loki `level` labels to keep; leave it out to keep every level. */
  levels?: readonly string[];
  contains?: string;
}

/** Names of a node set the regex lists before the ellipsis. */
const SHOWN_NAMES = 4;

const quote = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface HostFilter {
  matches: (host: string) => boolean;
  /** The regex of the `host` label, as the query shows it. */
  regex: string;
  /** Why a node set does not parse, null when it does. Such a filter matches no host. */
  error: string | null;
}

/**
 * The hosts a filter text stands for: a node set (it has a bracket) gives exact names, anything
 * else is a list of prefixes. Null for a blank text. A node set that does not parse matches
 * nothing, and the query keeps its raw text.
 */
export function hostFilter(text: string): HostFilter | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed.includes('[')) {
    try {
      const names = expand(trimmed);
      const set = new Set(names);
      const shown = names.slice(0, SHOWN_NAMES).map(escapeRegex);
      if (names.length > SHOWN_NAMES) shown.push('…');
      return { matches: (host) => set.has(host), regex: shown.join('|'), error: null };
    } catch (e) {
      if (!(e instanceof NodesetError)) throw e;
      return { matches: () => false, regex: trimmed, error: e.message };
    }
  }
  const prefixes = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '');
  return {
    matches: (host) => prefixes.some((p) => host.startsWith(p)),
    regex: prefixes.map((p) => `${escapeRegex(p)}.*`).join('|'),
    error: null,
  };
}

/** The LogQL of the filters: the selector of the stream, then the line filter, then the levels. */
export function toLogQL({ host, group, unit, levels, contains }: LogQuery): string {
  const selector = ['job="systemd-journal"'];
  if (group) selector.push(`fn=${quote(group)}`);
  const hosts = hostFilter(host ?? '');
  if (hosts !== null) selector.push(`host=~${quote(hosts.regex)}`);
  if (unit) selector.push(`unit=${quote(unit)}`);
  let query = `{${selector.join(', ')}}`;
  if (contains) query += ` |= ${quote(contains)}`;
  if (levels !== undefined && levels.length > 0) query += ` | level=~${quote(levels.join('|'))}`;
  return query;
}

/**
 * Grafana Explore on a LogQL query, in the URL shape Grafana documents for links from outside:
 * `panes` is a JSON object of panes, `schemaVersion` is 1. The POC knows no datasource uid, so it
 * names the datasource `loki`. The range is the last hour.
 */
export function exploreLogQLUrl(links: Config['links'], logql: string): string {
  const url = new URL(links.explore);
  const datasource = { type: 'loki', uid: 'loki' };
  url.searchParams.set(
    'panes',
    JSON.stringify({
      a: {
        datasource: datasource.uid,
        queries: [{ refId: 'A', expr: logql, queryType: 'range', datasource }],
        range: { from: 'now-1h', to: 'now' },
      },
    })
  );
  url.searchParams.set('schemaVersion', '1');
  return url.toString();
}
