import { describe, expect, it } from 'vitest';
import type { Alert, Host } from '../../data/model';
import { describeBurst, notifiable, notifiedKey } from './burst';

const alert = (n: number, over: Partial<Alert> = {}): Alert => ({
  fp: `fp${n}`,
  name: 'NodeDown',
  severity: 'critical',
  host: `c${n}`,
  rack: 'r12',
  summary: 's',
  since: 1000,
  state: 'firing',
  labels: { alertname: 'NodeDown' },
  ...over,
});

const host = (name: string, over: Partial<Host> = {}): Host => ({
  name,
  group: 'fn_compute',
  rack: 'r12',
  rackGroup: 'rack_r12',
  island: null,
  hw: 'hw_x',
  os: 'os_y',
  packs: {},
  fed: 'ok',
  hiddenError: false,
  latched: false,
  failed: [],
  notChecked: [],
  noneChecked: false,
  neverProbed: false,
  power: 'on',
  slurm: null,
  draining: false,
  notResponding: false,
  slurmReason: '',
  slurmReasonAt: null,
  partitions: [],
  ...over,
});

const hostsOf = (hs: Host[]): ReadonlyMap<string, Host> => new Map(hs.map((h) => [h.name, h]));
const many = (n: number, over: (i: number) => Partial<Alert> = () => ({})) =>
  Array.from({ length: n }, (_, i) => alert(i, over(i)));

describe('notifiable', () => {
  it('a firing critical notifies from critical', () => {
    expect(notifiable(alert(1), 'critical')).toBe(true);
  });

  it('a warning notifies only from warning', () => {
    const w = alert(1, { severity: 'warning' });
    expect(notifiable(w, 'critical')).toBe(false);
    expect(notifiable(w, 'warning')).toBe(true);
    expect(notifiable(alert(2, { severity: 'info' }), 'warning')).toBe(false);
  });

  it('pending, silenced and inhibited never notify', () => {
    for (const state of ['pending', 'silenced', 'inhibited'] as const) {
      expect(notifiable(alert(1, { state }), 'warning')).toBe(false);
    }
  });
});

describe('notifiedKey', () => {
  it('joins the fingerprint and the start time', () => {
    expect(notifiedKey(alert(1))).toBe('fp1@1000');
  });
});

describe('describeBurst', () => {
  it('40 alerts on rack r12 give "40 alerts on rack r12"', () => {
    const b = describeBurst(many(40), hostsOf([]));
    expect(b.title).toBe('40 alerts on rack r12');
    expect(b.label).toEqual({ name: 'rack', value: 'r12' });
  });

  it('no shared rack but a shared group gives "N alerts in group fn_compute"', () => {
    const alerts = many(4, (i) => ({ rack: undefined, host: `c${i}` }));
    const hosts = hostsOf(alerts.map((a, i) => host(a.host!, { rack: `r${i}` })));
    const b = describeBurst(alerts, hosts);
    expect(b.title).toBe('4 alerts in group fn_compute');
    expect(b.label).toEqual({ name: 'group', value: 'fn_compute' });
  });

  it('the order is rack, group, hw, partition', () => {
    const alerts = many(3, (i) => ({ rack: undefined, host: `c${i}` }));
    const mk = (over: (i: number) => Partial<Host>) =>
      hostsOf(alerts.map((a, i) => host(a.host!, { partitions: ['cpu'], ...over(i) })));
    expect(
      describeBurst(
        alerts,
        mk(() => ({}))
      ).title
    ).toBe('3 alerts on rack r12');
    expect(
      describeBurst(
        alerts,
        mk((i) => ({ rack: `r${i}` }))
      ).title
    ).toBe('3 alerts in group fn_compute');
    expect(
      describeBurst(
        alerts,
        mk((i) => ({ rack: `r${i}`, group: `fn_${i}` }))
      ).title
    ).toBe('3 alerts in hardware group hw_x');
    expect(
      describeBurst(
        alerts,
        mk((i) => ({ rack: `r${i}`, group: `fn_${i}`, hw: `hw_${i}` }))
      ).title
    ).toBe('3 alerts in partition cpu');
  });

  it('nothing shared counts racks: "40 alerts on 3 racks"', () => {
    const alerts = many(40, (i) => ({ rack: `r${i % 3}` }));
    const hosts = hostsOf(
      alerts.map((a, i) =>
        host(a.host!, { rack: a.rack, group: `fn_${i}`, hw: `hw_${i}`, partitions: [`p${i}`] })
      )
    );
    const b = describeBurst(alerts, hosts);
    expect(b.title).toBe('40 alerts on 3 racks');
    expect(b.label).toBeNull();
  });

  it('hosts with no rack or no hardware share neither', () => {
    const alerts = many(3, () => ({ rack: undefined }));
    const none = (over: (i: number) => Partial<Host> = () => ({})) =>
      hostsOf(
        alerts.map((a, i) => host(a.host!, { rack: null, hw: null, group: `fn_${i}`, ...over(i) }))
      );
    const b = describeBurst(alerts, none());
    expect(b.title).toBe('3 alerts');
    expect(b.label).toBeNull();
    // One host has them, the others do not.
    const one = describeBurst(
      alerts,
      none((i) => (i === 0 ? { rack: 'r1', hw: 'hw_x' } : {}))
    );
    expect(one.label).toBeNull();
    // Nor does it name the one rack: two of the three are on none.
    expect(one.title).toBe('3 alerts');
  });

  it('an alert with no known host leaves the racks of the others counted', () => {
    const alerts = many(3, (i) => ({ rack: undefined, host: i === 2 ? null : `c${i}` }));
    const hosts = hostsOf([host('c0', { rack: 'r1' }), host('c1', { rack: 'r2' })]);
    expect(describeBurst(alerts, hosts).title).toBe('3 alerts on 2 racks');
    const gone = alerts.map((a) => (a.host === null ? { ...a, host: 'gone' } : a));
    expect(describeBurst(gone, hosts).title).toBe('3 alerts on 2 racks');
  });

  it("an alert's own rack counts, whatever its host lacks", () => {
    const alerts = many(2, (i) => ({ rack: `r${i}` }));
    const hosts = hostsOf(
      alerts.map((a, i) => host(a.host!, { rack: null, hw: null, group: `fn_${i}` }))
    );
    expect(describeBurst(alerts, hosts).title).toBe('2 alerts on 2 racks');
  });

  it('one alert gives "<name> on <host>"', () => {
    const b = describeBurst([alert(7)], hostsOf([]));
    expect(b.title).toBe('NodeDown on c7');
    expect(b.label).toBeNull();
    expect(describeBurst([alert(7, { host: null })], hostsOf([])).title).toBe('NodeDown');
  });

  it('the body counts severities: "38 critical, 2 warning"', () => {
    const alerts = many(40, (i) => ({ severity: i < 2 ? 'warning' : 'critical' }));
    expect(describeBurst(alerts, hostsOf([])).body).toBe('38 critical, 2 warning');
    expect(describeBurst(many(3), hostsOf([])).body).toBe('3 critical');
  });

  it('worst is critical when one is', () => {
    const w = (i: number) => ({ severity: 'warning' as const, fp: `w${i}` });
    expect(describeBurst([alert(1, w(1)), alert(2, w(2))], hostsOf([])).worst).toBe('warning');
    expect(describeBurst([alert(1, w(1)), alert(2)], hostsOf([])).worst).toBe('critical');
  });

  it('tag is stable for the same alerts in any order', () => {
    const a = many(5);
    const b = describeBurst(a, hostsOf([])).tag;
    expect(describeBurst([...a].reverse(), hostsOf([])).tag).toBe(b);
    expect(describeBurst(a.slice(1), hostsOf([])).tag).not.toBe(b);
  });
});
