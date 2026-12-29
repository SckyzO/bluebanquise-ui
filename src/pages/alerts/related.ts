import type { Alert, Host } from '../../data/model';

/** The labels an alert gets from its host, or from itself for the rack. */
export type HostLabel = 'rack' | 'group' | 'hw' | 'partition';

export type RelatedLabel = HostLabel | 'name';

type Hosts = ReadonlyMap<string, Host>;

const hostOf = (a: Alert, hosts: Hosts) => (a.host === null ? undefined : hosts.get(a.host));

/** The rack of an alert: its own, else its host's, null when neither says. */
const rackOf = (a: Alert, hosts: Hosts) => a.rack ?? hostOf(a, hosts)?.rack ?? null;

/** Whether `alert` carries `value` for `label`, derived the same way for the related sections and the filters. */
export function carriesLabel(alert: Alert, label: HostLabel, value: string, hosts: Hosts): boolean {
  // An address can hold the label as it came, `rack_r05`: written before the hosts were known.
  if (label === 'rack') return rackOf(alert, hosts) === value || alert.labels.rack === value;
  const host = hostOf(alert, hosts);
  if (label === 'partition') return host?.partitions.includes(value) === true;
  return host?.[label] === value;
}

export interface RelatedSection {
  label: RelatedLabel;
  value: string;
  /** The first 5, newest first. */
  alerts: Alert[];
  /** The other alerts that share the value. */
  total: number;
  /** Every alert that carries the value, this one too: what the list behind Show all holds. */
  all: number;
}

const SHOWN = 5;
/** A value carried by at least this share of the firing alerts says nothing. */
const NOISE_SHARE = 0.9;

/**
 * The alerts that share a label with `alert`, one section per value, in label order
 * (rack, group, hw, partition, name). A host with several partitions gives one partition
 * section each, in the host's order. An empty section is left out.
 */
export function relatedAlerts(alert: Alert, alerts: Alert[], hosts: Hosts): RelatedSection[] {
  const firing = alerts.filter((a) => a.state === 'firing');
  const noisy = (carries: (a: Alert) => boolean): boolean =>
    firing.length > 0 && firing.filter(carries).length >= NOISE_SHARE * firing.length;

  const sections: RelatedSection[] = [];
  // The lists already given: a section that would list the same alerts again says nothing new.
  const listedBefore = new Set<string>();
  // `carries` says who shares the value (the noise check counts the alert itself); `listed`
  // narrows what the section shows.
  const add = (
    label: RelatedLabel,
    value: string | null,
    carries: (a: Alert) => boolean,
    listed: (a: Alert) => boolean = carries
  ) => {
    if (value === null || noisy(carries)) return;
    const found = alerts
      .filter((a) => a.fp !== alert.fp && listed(a))
      .sort((a, b) => b.since - a.since);
    if (found.length === 0) return;
    const key = found.map((a) => a.fp).join(',');
    if (listedBefore.has(key)) return;
    listedBefore.add(key);
    sections.push({
      label,
      value,
      alerts: found.slice(0, SHOWN),
      total: found.length,
      all: alerts.filter(carries).length,
    });
  };

  const own = hostOf(alert, hosts);
  // A fact the host lacks is null, which nothing shares.
  const share = (label: HostLabel, value: string | null) =>
    add(label, value, (a) => value !== null && carriesLabel(a, label, value, hosts));
  share('rack', rackOf(alert, hosts));
  share('group', own?.group ?? null);
  share('hw', own?.hw ?? null);
  for (const p of own?.partitions ?? []) share('partition', p);
  add(
    'name',
    alert.name,
    (a) => a.name === alert.name,
    (a) => a.name === alert.name && a.host !== alert.host
  );
  return sections;
}
