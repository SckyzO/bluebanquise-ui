// The LogQL of the Logs page: shown read-only under the filters, and carried by the Explore link.
import { escapeRegex, hostFilter, type LogFilter } from '../data/logQuery';

const quote = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The LogQL of the filters: the selector of the stream, then the line filter, then the levels. */
export function toLogQL({ host, group, unit, levels, contains }: Partial<LogFilter>): string {
  const selector = ['job="systemd-journal"'];
  if (group) selector.push(`fn=${quote(group)}`);
  const hosts = hostFilter(host ?? '');
  if (hosts !== null) selector.push(`host=~${quote(hosts.regex)}`);
  if (unit) selector.push(`unit=${quote(unit)}`);
  let query = `{${selector.join(', ')}}`;
  // The page ignores the case of the text, and `|=` would not: a regex with `(?i)` does.
  if (contains) query += ` |~ ${quote(`(?i)${escapeRegex(contains)}`)}`;
  if (levels !== undefined && levels.length > 0) query += ` | level=~${quote(levels.join('|'))}`;
  return query;
}
