import { expandBounded, NodesetError } from './nodeset';
import type { LogLevel } from './logLevels';
import type { InventoryHost, LogLine } from './model';

/** Lines one query asks the source for at most; the view keeps fewer (`MAX_LINES`). */
export const LOG_QUERY_LIMIT = 1000;

/** Under the packs' actions of a host when that limit leaves some out. */
export const AUDIT_CUT_TEXT = `Only the newest ${LOG_QUERY_LIMIT} pack events are read: older ones may be missing.`;

/** What the Logs filters and the time window say. An empty part does not filter. */
export interface LogQuery {
  /** Host name prefixes separated by commas (`g04, io`), or a node set (`c[001-016]`). */
  host: string;
  /** The exact name of one host, for its page; `host` is then empty. */
  only?: string;
  /** Function group: the site's label when its streams have one, or else the hosts of the group. */
  group: string;
  /** The rack, by the name shown. Loki knows none: the names of its hosts stand for it. */
  rack: string;
  unit: string;
  /** The levels to keep; empty keeps every line, those of no known level too. */
  levels: LogLevel[];
  contains: string;
  /** How far back the lines go, in ms. The source applies it, `compileLogQuery` does not. */
  windowMs: number;
  /** Lines at most, the newest. */
  limit: number;
  /** The oldest `limit` lines of the window rather than the newest. */
  oldest?: boolean;
}

/** What lines to count, by level: whatever their level, over the whole window. */
export type LogCountQuery = Omit<LogQuery, 'levels' | 'limit' | 'oldest'>;

/** The text as a regex that matches it literally, for JavaScript and for Loki's RE2 alike. */
export const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface HostFilter {
  matches: (host: string) => boolean;
  /** The hosts of a node set, null for prefixes and for a node set that does not parse. */
  names: readonly string[] | null;
  prefixes: readonly string[];
  /** Why a node set does not parse, null when it does. Such a filter matches no host. */
  error: string | null;
}

/**
 * The hosts a filter text stands for: a node set (it has a bracket) gives exact names, anything
 * else is a list of prefixes. Null for a blank text. A node set that does not parse matches
 * nothing.
 */
export function hostFilter(text: string): HostFilter | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed.includes('[')) {
    try {
      const names = expandBounded(trimmed);
      const set = new Set(names);
      return { matches: (host) => set.has(host), names: [...set], prefixes: [], error: null };
    } catch (e) {
      if (!(e instanceof NodesetError)) throw e;
      return { matches: () => false, names: null, prefixes: [], error: e.message };
    }
  }
  const prefixes = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '');
  return {
    matches: (host) => prefixes.some((p) => host.startsWith(p)),
    names: null,
    prefixes,
    error: null,
  };
}

/** The part of a query that picks lines; the window and the limit are the source's. */
export type LogFilter = Pick<
  LogQuery,
  'host' | 'only' | 'group' | 'rack' | 'unit' | 'levels' | 'contains'
>;

/** Every line of one host, for its page. */
export const linesOfHost = (name: string): LogFilter => ({
  host: '',
  only: name,
  group: '',
  rack: '',
  unit: '',
  levels: [],
  contains: '',
});

/** Where a host is: its function group, and its rack when it has one. */
export type Place = Pick<InventoryHost, 'group' | 'rack'>;

/** The place of each host, by its name. */
export const placesOf = (
  hosts: readonly (Place & Pick<InventoryHost, 'name'>)[]
): ReadonlyMap<string, Place> => new Map(hosts.map((h) => [h.name, h]));

/**
 * The test of a line against the filters, the time window apart. The host filter, the text and
 * the levels are resolved once here, not per line. Empty `levels` keeps every level.
 */
export function compileLogQuery(
  q: LogFilter,
  placeOf: ReadonlyMap<string, Place>
): (l: LogLine) => boolean {
  const host = hostFilter(q.host);
  const needle = q.contains.toLowerCase();
  const levels = new Set(q.levels);
  return (l) => {
    if (levels.size > 0 && !(l.level !== null && levels.has(l.level))) return false;
    if (q.only !== undefined && l.host !== q.only) return false;
    if (host !== null && !(l.host !== null && host.matches(l.host))) return false;
    const place = l.host === null ? undefined : placeOf.get(l.host);
    if (q.group !== '' && place?.group !== q.group) return false;
    if (q.rack !== '' && place?.rack !== q.rack) return false;
    if (q.unit !== '' && l.unit !== q.unit) return false;
    return needle === '' || l.text.toLowerCase().includes(needle);
  };
}
