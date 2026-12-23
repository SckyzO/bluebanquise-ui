import { describe, expect, it } from 'vitest';
import amAlerts from '../fixtures/am-alerts.json';
import promAlerts from '../fixtures/prom-alerts.json';
import type { AmAlertV2, PromAlertsResponse } from '../wire';
import { fromAmAlerts, fromPromAlerts, fromSilences } from './alerts';
import type { AmSilenceV2 } from '../wire';

const alerts = amAlerts as AmAlertV2[];
const prometheus = promAlerts as PromAlertsResponse;

describe('fromAmAlerts', () => {
  it('a suppressed alert is silenced, and names the silences that hold it', () => {
    const [clockSkew] = fromAmAlerts(alerts);
    expect(clockSkew).toEqual({
      fp: '8d3a1f0c2b7e4a96',
      name: 'NodeClockSkew',
      severity: 'warning',
      host: 'svc4',
      summary: 'Clock of svc4 is 2.4 s off',
      since: Date.parse('2026-11-15T09:30:00.000Z'),
      state: 'silenced',
      silencedBy: ['3f6e8a52-1c4d-4b7a-9e0f-2a5b6c7d8e9f'],
      labels: alerts[0].labels,
    });
    expect(fromAmAlerts(alerts)[1].silencedBy).toEqual([]);
  });

  it('an active alert is firing and keeps its rack label', () => {
    const nodeDown = fromAmAlerts(alerts)[1];
    expect(nodeDown.state).toBe('firing');
    expect(nodeDown.severity).toBe('critical');
    expect(nodeDown.host).toBe('c129');
    expect(nodeDown.rack).toBe('r05');
  });

  it('an unprocessed alert is firing, and an alert without a host label has no host', () => {
    // Alertmanager never holds a pending alert: unprocessed is a firing one not grouped yet.
    const drained = fromAmAlerts(alerts)[2];
    expect(drained.state).toBe('firing');
    expect(drained.host).toBeNull();
    expect(drained.severity).toBe('info');
    expect('rack' in drained).toBe(false);
  });

  it('an alert suppressed by an inhibition only is inhibited', () => {
    const inhibited: AmAlertV2 = {
      ...alerts[1],
      status: {
        state: 'suppressed',
        silencedBy: [],
        inhibitedBy: ['a4c9e2d17b3f5068'],
        mutedBy: [],
      },
    };
    expect(fromAmAlerts([inhibited])[0].state).toBe('inhibited');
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
    expect(fromAmAlerts([both])[0].state).toBe('silenced');
  });

  it('an alert muted by a time interval is silenced', () => {
    const muted: AmAlertV2 = {
      ...alerts[1],
      status: { state: 'suppressed', silencedBy: [], inhibitedBy: [], mutedBy: ['ops'] },
    };
    expect(fromAmAlerts([muted])[0].state).toBe('silenced');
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
    expect(fromAmAlerts([noSeverity, oddSeverity]).map((a) => a.severity)).toEqual([
      'warning',
      'warning',
    ]);
  });
});

describe('fromPromAlerts', () => {
  it('keeps only the pending alerts: firing ones come from Alertmanager', () => {
    const pending = fromPromAlerts(prometheus);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toEqual({
      fp: 'alertname=NodeMemoryPressure,host=c288,severity=warning',
      name: 'NodeMemoryPressure',
      severity: 'warning',
      host: 'c288',
      summary: 'Memory available below 5% on c288',
      since: Date.parse('2026-11-15T12:29:20.123Z'),
      state: 'pending',
      // No silence holds an alert Alertmanager does not have yet.
      silencedBy: [],
      labels: { alertname: 'NodeMemoryPressure', host: 'c288', severity: 'warning' },
    });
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
