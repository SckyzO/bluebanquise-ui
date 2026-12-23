import type { Alert, Host } from '../../data/model';

export type NotifyFrom = 'critical' | 'warning';

export interface Burst {
  title: string;
  body: string;
  worst: 'critical' | 'warning';
  /** The same for the same set of alerts in any order: the browser merges duplicates by it. */
  tag: string;
  label: { name: 'rack' | 'group' | 'hw' | 'partition'; value: string } | null;
}

export function notifiable(a: Alert, from: NotifyFrom): boolean {
  if (a.state !== 'firing') return false;
  return a.severity === 'critical' || (from === 'warning' && a.severity === 'warning');
}

/** A re-fired alert keeps its fingerprint but starts again, so it gets a new key. */
export function notifiedKey(a: Alert): string {
  return `${a.fp}@${a.since}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The first value every list holds, in the order of the first list; null when there is none. */
function shared(lists: string[][]): string | null {
  const [first, ...rest] = lists;
  if (first === undefined) return null;
  return first.find((v) => rest.every((l) => l.includes(v))) ?? null;
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function describeBurst(alerts: Alert[], hosts: ReadonlyMap<string, Host>): Burst {
  const hostOf = (a: Alert) => (a.host === null ? undefined : hosts.get(a.host));
  // null for a host the inventory knows with no rack, undefined for an alert with no known host.
  const rackOf = (a: Alert) => a.rack ?? hostOf(a)?.rack;

  const critical = alerts.filter((a) => a.severity === 'critical').length;
  const warning = alerts.filter((a) => a.severity === 'warning').length;
  const body = [critical > 0 ? `${critical} critical` : '', warning > 0 ? `${warning} warning` : '']
    .filter((s) => s !== '')
    .join(', ');
  const worst = critical > 0 ? 'critical' : 'warning';
  const keys = alerts.map(notifiedKey).sort();
  const tag = `bbui-${alerts.length}-${hash(keys.join('|'))}`;

  const only = alerts.length === 1 ? alerts[0] : undefined;
  if (only !== undefined) {
    const title = only.host === null ? only.name : `${only.name} on ${only.host}`;
    return { title, body, worst, tag, label: null };
  }

  // A value counts only when every alert has it: an alert with no known host, or whose host lacks
  // the fact, breaks the sharing.
  const perAlert = alerts.map((a) => {
    const h = hostOf(a);
    const rack = rackOf(a);
    return {
      rack: rack === undefined || rack === null ? [] : [rack],
      group: h === undefined ? [] : [h.group],
      hw: h === undefined || h.hw === null ? [] : [h.hw],
      partition: h?.partitions ?? [],
    };
  });
  const names = ['rack', 'group', 'hw', 'partition'] as const;
  const WORDS = {
    rack: 'on rack',
    group: 'in group',
    hw: 'in hardware group',
    partition: 'in partition',
  };
  for (const name of names) {
    const value = shared(perAlert.map((p) => p[name]));
    if (value !== null) {
      return {
        title: `${alerts.length} alerts ${WORDS[name]} ${value}`,
        body,
        worst,
        tag,
        label: { name, value },
      };
    }
  }

  // "on N racks" is false once a host is known to be on none.
  const racks = new Set(alerts.map(rackOf).filter((r) => r !== undefined));
  const title =
    racks.size > 0 && !racks.has(null)
      ? `${alerts.length} alerts on ${plural(racks.size, 'rack')}`
      : `${alerts.length} alerts`;
  return { title, body, worst, tag, label: null };
}
