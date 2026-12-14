import type { Alert, Host } from '../../data/model';

export type RelatedLabel = 'rack' | 'group' | 'hw' | 'partition' | 'name';

export interface RelatedSection {
  label: RelatedLabel;
  value: string;
  /** The first 5, newest first. */
  alerts: Alert[];
  /** Every alert that shares the value. */
  total: number;
}

const SHOWN = 5;
/** A value carried by at least this share of the firing alerts says nothing. */
const NOISE_SHARE = 0.9;

/**
 * The alerts that share a label with `alert`, one section per value, in label order
 * (rack, group, hw, partition, name). A host with several partitions gives one partition
 * section each, in the host's order. An empty section is left out.
 */
export function relatedAlerts(
  alert: Alert,
  alerts: Alert[],
  hosts: ReadonlyMap<string, Host>
): RelatedSection[] {
  const hostOf = (a: Alert) => (a.host === null ? undefined : hosts.get(a.host));
  const rackOf = (a: Alert) => a.rack ?? hostOf(a)?.rack;

  const firing = alerts.filter((a) => a.state === 'firing');
  const noisy = (carries: (a: Alert) => boolean): boolean =>
    firing.length > 0 && firing.filter(carries).length >= NOISE_SHARE * firing.length;

  const sections: RelatedSection[] = [];
  // `carries` says who shares the value (the noise check counts the alert itself); `listed`
  // narrows what the section shows.
  const add = (
    label: RelatedLabel,
    value: string | undefined,
    carries: (a: Alert) => boolean,
    listed: (a: Alert) => boolean = carries
  ) => {
    if (value === undefined || noisy(carries)) return;
    const found = alerts
      .filter((a) => a.fp !== alert.fp && listed(a))
      .sort((a, b) => b.since - a.since);
    if (found.length === 0) return;
    sections.push({ label, value, alerts: found.slice(0, SHOWN), total: found.length });
  };

  const own = hostOf(alert);
  add('rack', rackOf(alert), (a) => rackOf(a) === rackOf(alert));
  add('group', own?.group, (a) => hostOf(a)?.group === own?.group);
  add('hw', own?.hw, (a) => hostOf(a)?.hw === own?.hw);
  for (const p of own?.partitions ?? []) {
    add('partition', p, (a) => hostOf(a)?.partitions.includes(p) === true);
  }
  add(
    'name',
    alert.name,
    (a) => a.name === alert.name,
    (a) => a.name === alert.name && a.host !== alert.host
  );
  return sections;
}
