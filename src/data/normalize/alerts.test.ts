import { describe, expect, it } from 'vitest';
import amAlerts from '../fixtures/am-alerts.json';
import promAlerts from '../fixtures/prom-alerts.json';
import { DEFAULT_ALERT_RULES, type AlertRules } from '../hostOf';
import type { AmAlertV2, PromAlertsResponse } from '../wire';
import {
  fromAmAlerts,
  fromPromAlerts,
  fromPromFiring,
  fromRuleAlerts,
  fromSilences,
} from './alerts';
import type { AmSilenceV2 } from '../wire';

const alerts = amAlerts as AmAlertV2[];
const prometheus = promAlerts as PromAlertsResponse;

describe('fromAmAlerts', () => {
  it('a suppressed alert is silenced, and names the silences that hold it', () => {
    const [clockSkew] = fromAmAlerts(alerts, DEFAULT_ALERT_RULES, null);
    expect(clockSkew).toEqual({
      fp: '8d3a1f0c2b7e4a96',
      name: 'NodeClockSkew',
      severity: 'warning',
      host: 'svc4',
      summary: 'Clock of svc4 is 2.4 s off',
      since: Date.parse('2026-11-15T09:30:00.000Z'),
      state: 'silenced',
      silencedBy: ['3f6e8a52-1c4d-4b7a-9e0f-2a5b6c7d8e9f'],
      inhibitedBy: [],
      labels: alerts[0].labels,
    });
    expect(fromAmAlerts(alerts, DEFAULT_ALERT_RULES, null)[1].silencedBy).toEqual([]);
  });

  it('an active alert is firing and keeps its rack label', () => {
    const nodeDown = fromAmAlerts(alerts, DEFAULT_ALERT_RULES, null)[1];
    expect(nodeDown.state).toBe('firing');
    expect(nodeDown.severity).toBe('critical');
    expect(nodeDown.host).toBe('c129');
    expect(nodeDown.rack).toBe('r05');
  });

  it('an unprocessed alert is firing, and an alert without a host label has no host', () => {
    // Alertmanager never holds a pending alert: unprocessed is a firing one not grouped yet.
    const drained = fromAmAlerts(alerts, DEFAULT_ALERT_RULES, null)[2];
    expect(drained.state).toBe('firing');
    expect(drained.host).toBeNull();
    expect(drained.severity).toBe('info');
    expect('rack' in drained).toBe(false);
  });

  it('an alert suppressed by an inhibition only is inhibited, and names its inhibitor', () => {
    const inhibited: AmAlertV2 = {
      ...alerts[1],
      status: {
        state: 'suppressed',
        silencedBy: [],
        inhibitedBy: ['a4c9e2d17b3f5068'],
        mutedBy: [],
      },
    };
    const [alert] = fromAmAlerts([inhibited], DEFAULT_ALERT_RULES, null);
    expect(alert.state).toBe('inhibited');
    expect(alert.inhibitedBy).toEqual(['a4c9e2d17b3f5068']);
  });

  it('a silence wins over an inhibition', () => {
    const both: AmAlertV2 = {
      ...alerts[1],
      status: {
        state: 'suppressed',
        silencedBy: ['3f6e8a52-1c4d-4b7a-9e0f-2a5b6c7d8e9f'],
        inhibitedBy: ['a4c9e2d17b3f5068'],
        mutedBy: [],
      },
    };
    expect(fromAmAlerts([both], DEFAULT_ALERT_RULES, null)[0].state).toBe('silenced');
  });

  it('an alert muted by a time interval is silenced', () => {
    const muted: AmAlertV2 = {
      ...alerts[1],
      status: { state: 'suppressed', silencedBy: [], inhibitedBy: [], mutedBy: ['ops'] },
    };
    expect(fromAmAlerts([muted], DEFAULT_ALERT_RULES, null)[0].state).toBe('silenced');
  });

  it('a missing or unknown severity reads as warning', () => {
    const noSeverity: AmAlertV2 = {
      ...alerts[1],
      labels: { alertname: 'Custom', host: 'c001' },
    };
    const oddSeverity: AmAlertV2 = {
      ...alerts[1],
      labels: { alertname: 'Custom', severity: 'page' },
    };
    expect(
      fromAmAlerts([noSeverity, oddSeverity], DEFAULT_ALERT_RULES, null).map((a) => a.severity)
    ).toEqual(['warning', 'warning']);
  });
});

it('fromPromFiring gives the firing alerts only, by the same rules', () => {
  const read = (rules: AlertRules) =>
    fromPromFiring(prometheus, rules, null).map((a) => [a.name, a.host, a.state]);
  expect(read(DEFAULT_ALERT_RULES)).toEqual([['NodeDown', 'c129', 'firing']]);
  expect(read({ ...DEFAULT_ALERT_RULES, clusterWide: ['NodeDown'] })).toEqual([
    ['NodeDown', null, 'firing'],
  ]);
});

describe('fromPromAlerts', () => {
  it('keeps only the pending alerts: firing ones come from Alertmanager', () => {
    const pending = fromPromAlerts(prometheus, DEFAULT_ALERT_RULES, null);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toEqual({
      fp: 'alertname=HostOutOfMemory,host=mg1,severity=warning',
      name: 'HostOutOfMemory',
      severity: 'warning',
      host: 'mg1',
      summary: 'Memory available below 10% on mg1',
      since: Date.parse('2026-11-15T12:29:20.123Z'),
      state: 'pending',
      // No silence holds an alert Alertmanager does not have yet.
      silencedBy: [],
      labels: { alertname: 'HostOutOfMemory', host: 'mg1', severity: 'warning' },
    });
  });
});

describe('the rules of the site', () => {
  const am = (labels: Record<string, string>): AmAlertV2 => ({ ...alerts[1], labels });
  const pendingOf = (...labels: Record<string, string>[]): PromAlertsResponse => ({
    status: 'success',
    data: {
      alerts: labels.map((l) => ({ ...prometheus.data.alerts[0], state: 'pending', labels: l })),
    },
  });
  const inRack = (rack: string, rackGroup: string) => ({ rack, rackGroup });
  const known = new Map([
    ['c017', inRack('r05', 'rack_r05')],
    ['mg1', inRack('1', 'rack1')],
  ]);
  const slurmNode = { alertname: 'SlurmNodeCritical', node: 'c017', instance: 'mg1:9341' };
  const queue = { alertname: 'SlurmJobsPendingHigh', instance: 'mg1:9341' };
  const watchdog = { alertname: 'Watchdog', instance: 'prometheus:9090' };

  it('finds the host in the labels, firing or pending, and keeps every label', () => {
    for (const [alert] of [
      fromAmAlerts([am(slurmNode)], DEFAULT_ALERT_RULES, known),
      fromPromAlerts(pendingOf(slurmNode), DEFAULT_ALERT_RULES, known),
    ]) {
      expect(alert.host).toBe('c017');
      expect(alert.labels).toEqual(slurmNode);
    }
  });

  it('gives no host to an alert about a machine the inventory does not have', () => {
    expect(fromAmAlerts([am(watchdog)], DEFAULT_ALERT_RULES, known)[0].host).toBeNull();
  });

  it('gives no host to an alert about the whole cluster, whatever its labels', () => {
    const rules: AlertRules = { ...DEFAULT_ALERT_RULES, clusterWide: ['SlurmJobsPendingHigh'] };
    const named = { ...queue, host: 'mg1', node: 'mg1' };
    const list = [queue, named, { ...queue, alertname: 'Other' }];
    const hosts = [null, null, 'mg1'];
    expect(fromAmAlerts(list.map(am), rules, known).map((a) => a.host)).toEqual(hosts);
    expect(fromPromAlerts(pendingOf(...list), rules, known).map((a) => a.host)).toEqual(hosts);
    // Not in the list, it is about the machine that measures.
    expect(fromAmAlerts([am(queue)], DEFAULT_ALERT_RULES, known)[0].host).toBe('mg1');
  });

  it('leaves an ignored alert out, firing or pending: every matcher must hold', () => {
    const rules: AlertRules = {
      ...DEFAULT_ALERT_RULES,
      ignore: [
        { name: 'alertname', op: '=~', value: 'Watch.+' },
        { name: 'instance', op: '=', value: 'prometheus:9090' },
      ],
    };
    const list = [watchdog, { ...watchdog, instance: 'mg1:9090' }, queue];
    const kept = list.slice(1);
    expect(fromAmAlerts(list.map(am), rules, known).map((a) => a.labels)).toEqual(kept);
    expect(fromPromAlerts(pendingOf(...list), rules, known).map((a) => a.labels)).toEqual(kept);
  });

  it('reads the rack from its label alone, whatever the host', () => {
    const list = [am({ ...slurmNode, rack: 'r01' }), am(slurmNode)];
    const [racked, bare] = fromAmAlerts(list, DEFAULT_ALERT_RULES, known);
    expect(racked.rack).toBe('r01');
    expect('rack' in bare).toBe(false);
  });

  it.each([
    ['r05', 'r05'],
    ['rack_r05', 'r05'],
    ['rack1', '1'],
    ['1', '1'],
    ['05', '05'],
    ['annex', 'annex'],
  ])('reads the label %s as the rack %s, on a host or not', (rack, shown) => {
    const list = [am({ ...slurmNode, rack }), am({ alertname: 'PduDown', rack })];
    const alerts = fromAmAlerts(list, DEFAULT_ALERT_RULES, known);
    expect(alerts.map((a) => a.rack)).toEqual([shown, shown]);
    expect(alerts.map((a) => a.labels.rack)).toEqual([rack, rack]);
    expect(fromAmAlerts(list, DEFAULT_ALERT_RULES, null)[0].rack).toBe(rack);
  });

  it('goes by the host when two racks share the name that the label gives', () => {
    const both = new Map([
      ['c1', inRack('rack1', 'rack1')],
      ['c2', inRack('rack_1', 'rack_1')],
      ['c11', inRack('rack_11', 'rack_11')],
    ]);
    const rackOf = (labels: Record<string, string>) =>
      fromAmAlerts([am({ alertname: 'X', ...labels })], DEFAULT_ALERT_RULES, both)[0].rack;
    expect(rackOf({ host: 'c1', rack: '1' })).toBe('rack1');
    expect(rackOf({ host: 'c2', rack: '1' })).toBe('rack_1');
    // Another rack than its host's: the label stands, as for any host.
    expect(rackOf({ host: 'c11', rack: '1' })).toBe('1');
    expect(rackOf({ rack: '1' })).toBe('1');
  });

  it('leaves a label that names another rack than the host is in', () => {
    const racks = new Map([
      ['c1', inRack('rack_a1', 'rack_a1')],
      ['c2', inRack('rack-a1', 'rack-a1')],
      ['c3', inRack('1', 'rack1')],
    ]);
    const alert = am({ alertname: 'X', host: 'c1', rack: '1' });
    expect(fromAmAlerts([alert], DEFAULT_ALERT_RULES, racks)[0].rack).toBe('1');
  });
});

describe('fromSilences', () => {
  it('reads times in ms, the state, and a matcher without isEqual as an equality', () => {
    const silence: AmSilenceV2 = {
      id: '3f6e8a52-1c4d-4b7a-9e0f-2a5b6c7d8e9f',
      status: { state: 'active' },
      updatedAt: '2026-11-15T09:30:00.000Z',
      matchers: [{ name: 'alertname', value: 'NodeClockSkew', isRegex: false }],
      startsAt: '2026-11-15T09:30:00.000Z',
      endsAt: '2026-11-15T13:30:00.000Z',
      createdBy: 'akim',
      comment: 'chrony rework',
      annotations: {},
    };
    expect(fromSilences([silence])).toEqual([
      {
        id: silence.id,
        matchers: [{ name: 'alertname', value: 'NodeClockSkew', isRegex: false, isEqual: true }],
        createdBy: 'akim',
        comment: 'chrony rework',
        startsAt: Date.parse('2026-11-15T09:30:00.000Z'),
        endsAt: Date.parse('2026-11-15T13:30:00.000Z'),
        state: 'active',
      },
    ]);
  });

  it('gives null for the author and the comment a viewer does not get', () => {
    const silence: AmSilenceV2 = {
      id: 's-1',
      status: { state: 'active' },
      updatedAt: '2026-11-15T09:30:00.000Z',
      matchers: [],
      startsAt: '2026-11-15T09:30:00.000Z',
      endsAt: '2026-11-15T13:30:00.000Z',
    };
    expect(fromSilences([silence])[0]).toMatchObject({ createdBy: null, comment: null });
  });

  // A pin, not a failing-first test: the normalizer kept `isRegex` before silences on node lists.
  it('keeps a regex matcher as a regex: host=~"c301|c302"', () => {
    const silence: AmSilenceV2 = {
      id: '0b1c2d3e-4f50-4617-8829-3a4b5c6d7e8f',
      status: { state: 'active' },
      updatedAt: '2026-11-15T09:30:00.000Z',
      matchers: [{ name: 'host', value: 'c301|c302', isRegex: true, isEqual: true }],
      startsAt: '2026-11-15T09:30:00.000Z',
      endsAt: '2026-11-22T09:30:00.000Z',
      createdBy: 'jdoe',
      comment: 'rack r10',
      annotations: {},
    };
    expect(fromSilences([silence])[0].matchers).toEqual([
      { name: 'host', value: 'c301|c302', isRegex: true, isEqual: true },
    ]);
  });
});

describe('fromRuleAlerts', () => {
  type Wire = PromAlertsResponse['data']['alerts'][number];
  const wire = (over: Partial<Wire> & { labels?: Record<string, string> } = {}): Wire => ({
    labels: { alertname: 'HostOutOfMemory', host: 'c017', severity: 'critical' },
    annotations: {},
    state: 'firing',
    activeAt: '2026-11-15T12:29:20.123456789Z',
    value: '4',
    ...over,
  });
  const answer = (...list: Wire[]): PromAlertsResponse => ({
    status: 'success',
    data: { alerts: list },
  });
  const read = (...list: Wire[]) => fromRuleAlerts(answer(...list), DEFAULT_ALERT_RULES, null);

  it('gives an alert as Prometheus holds it, its times in milliseconds', () => {
    expect(read(wire({ keepFiringSince: '2026-11-15T12:40:00.987654321Z' }))).toEqual([
      {
        name: 'HostOutOfMemory',
        severity: 'critical',
        host: 'c017',
        state: 'firing',
        activeAt: Date.parse('2026-11-15T12:29:20.123Z'),
        keepFiringSince: Date.parse('2026-11-15T12:40:00.987Z'),
        ignored: false,
        labels: { alertname: 'HostOutOfMemory', host: 'c017', severity: 'critical' },
      },
    ]);
  });

  it('keeps the pending and the firing alerts, not the inactive ones', () => {
    const states = (['pending', 'firing', 'inactive'] as const).map((state, i) =>
      wire({ state, labels: { alertname: `A${i}` } })
    );
    expect(read(...states).map((a) => [a.name, a.state])).toEqual([
      ['A0', 'pending'],
      ['A1', 'firing'],
    ]);
  });

  it('gives nothing for an alert of a state it does not know, before it reads the labels', () => {
    const unknown = { state: 'resolved' } as unknown as Wire;
    expect(read(unknown, {} as Wire)).toEqual([]);
  });

  it('gives no end of the condition to an alert that is not held', () => {
    expect(read(wire())[0]!.keepFiringSince).toBeNull();
    // Go's zero time: no time at all.
    expect(read(wire({ keepFiringSince: '0001-01-01T00:00:00Z' }))[0]!.keepFiringSince).toBeNull();
  });

  it('keeps an alert the site ignores, and flags it', () => {
    const rules: AlertRules = {
      ...DEFAULT_ALERT_RULES,
      ignore: [{ name: 'alertname', op: '=', value: 'HostOutOfMemory' }],
    };
    const other = wire({ labels: { alertname: 'NodeDown', host: 'c017' } });
    const found = fromRuleAlerts(answer(wire(), other), rules, null);
    expect(found.map((a) => [a.name, a.ignored])).toEqual([
      ['HostOutOfMemory', true],
      ['NodeDown', false],
    ]);
  });

  it('gives the same list whatever the order of the answer', () => {
    // Prometheus lists the alerts of a rule in no order of its own.
    const list = ['c2', 'c1', 'c3'].map((host) =>
      wire({ labels: { alertname: 'HostOutOfMemory', host } })
    );
    expect(read(...list)).toEqual(read(...[...list].reverse()));
    expect(read(...list).map((a) => a.host)).toEqual(['c1', 'c2', 'c3']);
  });
});
