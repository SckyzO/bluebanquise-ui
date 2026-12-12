// The LogQL of the Logs page: shown read-only under the filters, and carried by the Explore link.
import { hostFilter, type LogQuery } from '../data/logQuery';

const quote = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The LogQL of the filters: the selector of the stream, then the line filter, then the levels. */
export function toLogQL({
  host,
  group,
  unit,
  levels,
  contains,
}: Partial<Pick<LogQuery, 'host' | 'group' | 'unit' | 'levels' | 'contains'>>): string {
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
