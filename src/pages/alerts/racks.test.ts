// The alerts of a site whose racks are `rack1`, `rack2`: their `rack` label is what Prometheus was
// told, which may be the group's name, the short one, or nothing.
import { describe, expect, it } from 'vitest';
import { describeBurst } from '../../app/notify/burst';
import { DEFAULT_ALERT_RULES } from '../../data/hostOf';
import { fromWire } from '../../data/normalize';
import { fromFederator } from '../../data/normalize/federator';
import { NO_PARTS } from '../../data/normalize/parts';
import { DEFAULT_GROUP_PREFIXES } from '../../data/racks';
import type { AmAlertV2 } from '../../data/wire';
import { filterAlerts, groupAlerts, SEVERITIES } from './groups';
import { relatedAlerts } from './related';

const NOW = Date.parse('2026-12-29T08:00:00Z');

/** The alerts and the hosts of the snapshot: `racks` is the group of each host, `labels` of each alert. */
function site(racks: Record<string, string>, labels: Record<string, string>[]) {
  const inventory = fromFederator(
    {
      hosts: Object.entries(racks).map(([host, rack], i) => ({
        host,
        // A group and a hardware each, so that the rack alone is what they share.
        group: `fn_${i}`,
        groups: [`fn_${i}`, rack],
      })),
    },
    DEFAULT_GROUP_PREFIXES
  );
  const alerts = labels.map((own, i): AmAlertV2 => ({
    fingerprint: `fp${i}`,
    labels: { alertname: `Alert${i}`, severity: 'critical', ...own },
    annotations: {},
    startsAt: new Date(NOW - 60_000).toISOString(),
    endsAt: new Date(NOW + 60_000).toISOString(),
    updatedAt: new Date(NOW).toISOString(),
    status: { state: 'active', silencedBy: [], inhibitedBy: [], mutedBy: [] },
    receivers: [],
  }));
  const part = <T>(data: T) => ({ data, at: NOW, failure: null });
  const snapshot = fromWire(
    { ...NO_PARTS, inventory: part(inventory), alerts: part(alerts) },
    NOW,
    { alertmanager: 30, prometheus: 30, loki: 30 },
    DEFAULT_ALERT_RULES
  );
  return { alerts: snapshot.alerts, hosts: new Map(snapshot.hosts.map((h) => [h.name, h])) };
}

const NO_FILTER = { severities: new Set(SEVERITIES), state: 'all', query: '' } as const;
const RACK_1: Record<string, string>[] = [
  { host: 'c1', rack: 'rack1' },
  { host: 'c2', rack: '1' },
  { host: 'c3' },
  // A switch: no host of the list, its label alone says where it is.
  { device: 'sw1', rack: 'rack1' },
];
const OTHER = Array.from({ length: 6 }, () => ({ host: 'd1', rack: 'rack2' }));

describe('the alerts of one rack, on a site with rack1', () => {
  const racks = { c1: 'rack1', c2: 'rack1', c3: 'rack1', d1: 'rack2' };

  it('stay together in a notification', () => {
    const { alerts, hosts } = site(racks, RACK_1);
    expect(describeBurst(alerts, hosts)).toMatchObject({
      title: '4 alerts on rack 1',
      label: { name: 'rack', value: '1' },
    });
  });

  it('stay together in the drawer of one, whichever it is, and in the filter', () => {
    const { alerts, hosts } = site(racks, [...RACK_1, ...OTHER]);
    for (const alert of alerts.slice(0, 4)) {
      const section = relatedAlerts(alert, alerts, hosts).find((s) => s.label === 'rack');
      expect(section).toMatchObject({ value: '1', total: 3, all: 4 });
    }
    const found = filterAlerts(alerts, { ...NO_FILTER, rack: '1' }, hosts);
    expect(found.map((a) => a.fp)).toEqual(['fp0', 'fp1', 'fp2', 'fp3']);
  });

  it('give one rack to their line, and keep the label as it came', () => {
    const { alerts } = site(
      racks,
      RACK_1.map((labels) => ({ ...labels, alertname: 'NodeDown' }))
    );
    expect(groupAlerts(alerts)[0]!.racks).toEqual(['1']);
    expect(alerts.map((a) => a.labels.rack)).toEqual(['rack1', '1', undefined, 'rack1']);
  });

  it('name their racks in the order of the numbers', () => {
    const { alerts } = site(
      { c1: 'rack1', c2: 'rack2', c10: 'rack10' },
      ['10', '2', '1'].map((n) => ({ host: `c${n}`, rack: `rack${n}`, alertname: 'NodeDown' }))
    );
    expect(groupAlerts(alerts)[0]!.racks).toEqual(['1', '2', '10']);
  });

  it('are not those of rack_1, which is another one', () => {
    const { alerts, hosts } = site({ c1: 'rack1', c2: 'rack_1' }, [
      { host: 'c1', rack: '1' },
      { host: 'c2', rack: '1' },
      { host: 'c1' },
    ]);
    const inRack = (rack: string) =>
      filterAlerts(alerts, { ...NO_FILTER, rack }, hosts).map((a) => a.fp);
    expect(inRack('rack1')).toEqual(['fp0', 'fp2']);
    expect(inRack('rack_1')).toEqual(['fp1']);
  });

  it('keep a label that names no rack of the inventory', () => {
    const { alerts } = site(racks, [{ device: 'pdu1', rack: 'annex' }]);
    expect(alerts[0]!.rack).toBe('annex');
  });
});
