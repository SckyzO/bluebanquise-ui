import { describe, expect, it } from 'vitest';
import { computeAlerts, silence } from './alerts';
import { alertsDay, ENDED_ALERTS, keepEnded } from './alertsDay';
import { createWorld, type SimAlert, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;

/** A cluster with no alert, now or before. */
function quiet(): World {
  const w = createWorld(NOW);
  w.alerts = [];
  w.endedAlerts = [];
  return w;
}

const ALERT: SimAlert = {
  name: 'HostHighLoad',
  severity: 'warning',
  host: 'c001',
  summary: 'c001 is loaded',
  since: NOW,
  state: 'firing',
  derived: false,
};
const warnings = (w: World, end: number) => alertsDay(w, end).map((hour) => hour.counts!.warning);
/** The hours, the last one first, in which an alert is counted. */
const hoursAgo = (w: World, end: number) =>
  warnings(w, end)
    .reverse()
    .flatMap((n, ago) => (n > 0 ? [ago] : []));

describe('alertsDay', () => {
  it('has 24 hours, the last one ending now, to the millisecond', () => {
    const day = alertsDay(quiet(), NOW + 1234);
    expect(day).toHaveLength(24);
    expect(day[23]!.end).toBe(NOW + 1234);
    expect(day[0]!.end).toBe(NOW + 1234 - 23 * HOUR);
    expect(day.map((hour) => hour.counts)).toEqual(
      Array(24).fill({ critical: 0, warning: 0, info: 0 })
    );
  });

  it('counts an alert in each hour that it fired in', () => {
    const w = quiet();
    w.alerts = [{ ...ALERT, since: NOW - 2.5 * HOUR }];
    expect(hoursAgo(w, NOW)).toEqual([0, 1, 2]);
  });

  it('counts an alert that is silenced', () => {
    const w = quiet();
    w.alerts = [ALERT];
    silence(w, { hosts: ['c001'], endsAt: NOW + HOUR, comment: 'known' }, 'jdoe');
    expect(hoursAgo(w, NOW)).toEqual([0]);
  });

  it('keeps an alert that ended in the hours it fired in', () => {
    const w = quiet();
    keepEnded(w, [{ ...ALERT, since: NOW - 3.5 * HOUR }], NOW - 1.5 * HOUR);
    expect(hoursAgo(w, NOW)).toEqual([1, 2, 3]);
  });

  it('counts once an alert that ended and fires again in the hour', () => {
    const w = quiet();
    keepEnded(w, [{ ...ALERT, since: NOW - 50 * MIN }], NOW - 40 * MIN);
    w.alerts = [{ ...ALERT, since: NOW - 10 * MIN }];
    expect(warnings(w, NOW).at(-1)).toBe(1);
    w.alerts.push({ ...ALERT, host: 'c002' });
    expect(warnings(w, NOW).at(-1)).toBe(2);
  });

  it('leaves out an alert that is only pending, and one that ended so', () => {
    const w = quiet();
    const pending: SimAlert = { ...ALERT, state: 'pending' };
    w.alerts = [pending];
    keepEnded(w, [pending], NOW);
    expect(hoursAgo(w, NOW)).toEqual([]);
  });

  it('counts by severity', () => {
    const w = quiet();
    w.alerts = [
      { ...ALERT, severity: 'critical' },
      { ...ALERT, host: 'c002', severity: 'info' },
      { ...ALERT, host: 'c003' },
    ];
    expect(alertsDay(w, NOW).at(-1)!.counts).toEqual({ critical: 1, warning: 1, info: 1 });
  });

  it('has the alerts of a node that fell and came back', () => {
    const w = quiet();
    computeAlerts(w, NOW);
    const before = alertsDay(w, NOW).at(-1)!.counts!.critical;
    w.byName.get('c010')!.power.state = 'off';
    computeAlerts(w, NOW + MIN);
    const fallen = alertsDay(w, NOW + MIN).at(-1)!.counts!.critical;
    expect(fallen).toBeGreaterThan(before);
    w.byName.get('c010')!.power.state = 'on';
    computeAlerts(w, NOW + 2 * MIN);
    expect(w.alerts.some((a) => a.host === 'c010' && a.name === 'NodeDown')).toBe(false);
    expect(alertsDay(w, NOW + 2 * MIN).at(-1)!.counts!.critical).toBe(fallen);
  });
});

describe('the alerts that ended', () => {
  it('are forgotten after a day', () => {
    const w = quiet();
    keepEnded(w, [ALERT], NOW);
    keepEnded(w, [], NOW + 24 * HOUR - 1);
    expect(w.endedAlerts).toHaveLength(1);
    keepEnded(w, [], NOW + 24 * HOUR);
    expect(w.endedAlerts).toEqual([]);
  });

  it('are 5,000 at most, the oldest leaving first', () => {
    const w = quiet();
    keepEnded(w, [ALERT], NOW);
    keepEnded(
      w,
      Array.from({ length: ENDED_ALERTS }, (_, i) => ({ ...ALERT, host: `n${i}` })),
      NOW + 1
    );
    expect(w.endedAlerts).toHaveLength(5000);
    expect(w.endedAlerts[0]!.key).toBe('HostHighLoad|n0');
  });
});

describe('the day before the demo', () => {
  it.each(['small', 'medium', 'large'] as const)(
    'has alerts, all over at the start: %s',
    (size) => {
      const w = createWorld(NOW, undefined, size);
      const ended = w.endedAlerts.map((a) => a.endedAt);
      expect(ended.length).toBeGreaterThan(10);
      expect(ended).toEqual([...ended].sort((a, b) => a - b));
      for (const { since, endedAt } of w.endedAlerts) {
        expect(since).toBeGreaterThan(NOW - 24 * HOUR);
        expect(endedAt).toBeGreaterThan(since);
        expect(endedAt).toBeLessThan(w.runStart);
      }
    }
  );

  it('has other hosts and other severities from one hour to the next', () => {
    const { endedAlerts } = createWorld(NOW);
    // 45 alerts, 4 an hour at most: with the same draws each hour there would be 4 of them.
    expect(new Set(endedAlerts.map((a) => a.key)).size).toBeGreaterThan(24);
  });

  it('is the same each time, and nothing joins it as the demo runs', () => {
    const w = createWorld(NOW);
    const start = [...w.endedAlerts];
    expect(createWorld(NOW).endedAlerts).toEqual(start);
    expect(alertsDay(w, NOW)).toEqual(alertsDay(w, NOW));
    keepEnded(w, [], NOW + 5 * HOUR);
    expect(w.endedAlerts).toEqual(start.filter((a) => a.endedAt > NOW - 19 * HOUR));
  });
});
