// What a group of many alerts shows in place of a line for each: its whole racks, then the others.
import { countText } from '../../data/clusterSize';
import type { Alert, Host } from '../../data/model';
import { rackWords } from '../../data/rackWords';
import { isWhole } from '../../data/units';

/** The most alerts of a group that has a line for each, and may start open. */
export const OPEN_MAX = 10;

/** The racks that the header of a group names, before it counts the others. */
const RACKS_NAMED = 3;

export interface RackLine {
  rack: string;
  /** Its hosts that have an alert of the group, in the order of the inventory. */
  hosts: string[];
  alerts: Alert[];
}

export interface GroupLines {
  /** In natural order: r9 before r10. */
  racks: RackLine[];
  others: Alert[];
}

/**
 * The racks where more than `whole` percent of the hosts, and two at least, have one of these alerts.
 * The rack is the one of the host in the inventory: the label of an alert can say another.
 */
export function groupLines(alerts: Alert[], hosts: readonly Host[], whole: number): GroupLines {
  const on = new Set(alerts.map((a) => a.host));
  const sizes = new Map<string, number>();
  const hit = new Map<string, string[]>();
  for (const { name, rack } of hosts) {
    if (rack === null) continue;
    sizes.set(rack, (sizes.get(rack) ?? 0) + 1);
    if (!on.has(name)) continue;
    const names = hit.get(rack);
    if (names === undefined) hit.set(rack, [name]);
    else names.push(name);
  }
  const racks = [...hit]
    .filter(([rack, names]) => names.length > 1 && isWhole(names.length, sizes.get(rack)!, whole))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([rack, names]): RackLine => ({ rack, hosts: names, alerts: [] }));
  const lineOf = new Map(racks.flatMap((line) => line.hosts.map((name) => [name, line] as const)));
  const others: Alert[] = [];
  for (const alert of alerts) {
    const line = alert.host === null ? undefined : lineOf.get(alert.host);
    (line?.alerts ?? others).push(alert);
  }
  return { racks, others };
}

const counted = (n: number, one: string, many: string) => `${countText(n)} ${n === 1 ? one : many}`;

/** "whole rack r202 (32), and 59 other hosts in 53 racks". `racks`: the rack of each host. */
export function insideText(lines: GroupLines, racks: ReadonlyMap<string, string | null>): string {
  const parts: string[] = [];
  if (lines.racks.length > 0) {
    const named = lines.racks
      .slice(0, RACKS_NAMED)
      .map(({ rack, hosts }) => `${rack} (${countText(hosts.length)})`)
      .join(', ');
    const more = lines.racks.length - RACKS_NAMED;
    parts.push(
      `whole ${lines.racks.length === 1 ? 'rack' : 'racks'} ${named}${more > 0 ? ` and ${countText(more)} more` : ''}`
    );
  }
  const hosts = [...new Set(lines.others.flatMap((a) => a.host ?? []))];
  if (hosts.length > 0) {
    const other = lines.racks.length > 0 ? 'other ' : '';
    const where = rackWords(hosts, racks);
    parts.push(
      `${counted(hosts.length, `${other}host`, `${other}hosts`)}${where === null ? '' : ` ${where}`}`
    );
  }
  const hostless = lines.others.filter((a) => a.host === null).length;
  if (hostless > 0) parts.push(`${counted(hostless, 'alert', 'alerts')} about no host`);
  const last = parts.pop() ?? '';
  return parts.length === 0 ? last : `${parts.join(', ')}, and ${last}`;
}
