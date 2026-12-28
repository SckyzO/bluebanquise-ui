import { expandBounded, NodesetError } from './nodeset';
import type { LogLine } from './model';

/** Lines one query asks the source for at most; the view keeps fewer (`MAX_LINES`). */
export const LOG_QUERY_LIMIT = 1000;

/** What the Logs filters and the time window say. An empty part does not filter. */
export interface LogQuery {
  /** Host name prefixes separated by commas (`g04, io`), or a node set (`c[001-016]`). */
  host: string;
  /** The exact name of one host, for its page; `host` is then empty. */
  only?: string;
  /** Function group, as the `fn` label of the stream. */
  group: string;
  unit: string;
  /** Loki `level` labels to keep; empty keeps every level. */
  levels: string[];
  contains: string;
  /** How far back the lines go, in ms. The source applies it, `compileLogQuery` does not. */
  windowMs: number;
  /** Lines at most, the newest. */
  limit: number;
  /** The oldest `limit` lines of the window rather than the newest. */
  oldest?: boolean;
}

/** Names of a node set the regex lists before the ellipsis. */
const SHOWN_NAMES = 4;

/** The text as a regex that matches it literally, for JavaScript and for Loki's RE2 alike. */
export const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
      const names = expandBounded(trimmed);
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

/** The part of a query that picks lines; the window and the limit are the source's. */
export type LogFilter = Pick<LogQuery, 'host' | 'only' | 'group' | 'unit' | 'levels' | 'contains'>;

/**
 * The test of a line against the filters, the time window apart. The host filter, the text and
 * the levels are resolved once here, not per line. Empty `levels` keeps every level.
 */
export function compileLogQuery(
  q: LogFilter,
  groupOf: ReadonlyMap<string, string>
): (l: LogLine) => boolean {
  const host = hostFilter(q.host);
  const needle = q.contains.toLowerCase();
  const levels = new Set(q.levels);
  return (l) => {
    if (levels.size > 0 && !(l.level !== null && levels.has(l.level))) return false;
    if (q.only !== undefined && l.host !== q.only) return false;
    if (host !== null && !(l.host !== null && host.matches(l.host))) return false;
    if (q.group !== '' && (l.host === null || groupOf.get(l.host) !== q.group)) return false;
    if (q.unit !== '' && l.unit !== q.unit) return false;
    return needle === '' || l.text.toLowerCase().includes(needle);
  };
}
