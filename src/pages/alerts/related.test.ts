import { describe, expect, it } from 'vitest';
import type { Alert, Host } from '../../data/model';
import { carriesLabel, relatedAlerts } from './related';

const alert = (n: number, over: Partial<Alert> = {}): Alert => ({
  fp: `fp${n}`,
  name: 'NodeDown',
  severity: 'critical',
  host: `c${n}`,
  summary: 's',
  since: 1000 + n,
  state: 'firing',
  labels: { alertname: 'NodeDown' },
  ...over,
});

const host = (name: string, over: Partial<Host> = {}): Host => ({
  name,
  group: 'fn_compute',
  rack: 'r1',
  rackGroup: 'rack_r1',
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

/** Eight filler firing alerts on unrelated hosts, so no label reaches 90 %. */
const filler = (): { alerts: Alert[]; hosts: Host[] } => {
  const hosts = Array.from({ length: 8 }, (_, i) =>
    host(`z${i}`, { rack: `rz${i}`, group: `fn_z${i}`, hw: `hw_z${i}`, partitions: [`pz${i}`] })
  );
  const alerts = hosts.map((h, i) => alert(100 + i, { name: `Other${i}`, host: h.name }));
  return { alerts, hosts };
};

describe('relatedAlerts', () => {
  it('lists the same rack, group, hw, partition and name, in that order', () => {
    const f = filler();
    const hosts = [
      host('a', { rack: 'r1', group: 'fn_a', hw: 'hw_a', partitions: ['p1'] }),
      host('b', { rack: 'r1', group: 'fn_b', hw: 'hw_b', partitions: [] }),
      host('c', { rack: 'r2', group: 'fn_a', hw: 'hw_c', partitions: [] }),
      host('d', { rack: 'r3', group: 'fn_d', hw: 'hw_a', partitions: [] }),
      host('e', { rack: 'r4', group: 'fn_e', hw: 'hw_e', partitions: ['p1'] }),
      host('f', { rack: 'r5', group: 'fn_f', hw: 'hw_f', partitions: [] }),
    ];
    const self = alert(1, { name: 'N', host: 'a' });
    const all = [
      self,
      alert(2, { name: 'X', host: 'b' }),
      alert(3, { name: 'X', host: 'c' }),
      alert(4, { name: 'X', host: 'd' }),
      alert(5, { name: 'X', host: 'e' }),
      alert(6, { name: 'N', host: 'f' }),
      ...f.alerts,
    ];
    const out = relatedAlerts(self, all, hostsOf([...hosts, ...f.hosts]));
    expect(out.map((s) => [s.label, s.value, s.alerts.map((a) => a.fp)])).toEqual([
      ['rack', 'r1', ['fp2']],
      ['group', 'fn_a', ['fp3']],
      ['hw', 'hw_a', ['fp4']],
      ['partition', 'p1', ['fp5']],
      ['name', 'N', ['fp6']],
    ]);
  });

  it('leaves out empty sections and the alert itself', () => {
    const f = filler();
    const hosts = [host('a', { rack: 'r1' }), host('b', { rack: 'r1', group: 'fn_b', hw: 'hw_b' })];
    const self = alert(1, { host: 'a', name: 'N' });
    const out = relatedAlerts(
      self,
      [self, alert(2, { host: 'b', name: 'X' }), ...f.alerts],
      hostsOf([...hosts, ...f.hosts])
    );
    expect(out.map((s) => s.label)).toEqual(['rack']);
    expect(out[0]?.alerts.map((a) => a.fp)).toEqual(['fp2']);
    expect(out[0]?.total).toBe(1);
  });

  it('counts the alert itself when it checks whether a name is noise', () => {
    // Nine of ten firing alerts are named N, itself included: the name says nothing.
    const hosts = Array.from({ length: 10 }, (_, i) =>
      host(`h${i}`, { rack: `r${i}`, group: `fn_${i}`, hw: `hw_${i}` })
    );
    const all = hosts.map((h, i) => alert(i, { host: h.name, name: i < 9 ? 'N' : 'Other' }));
    expect(relatedAlerts(all[0] as Alert, all, hostsOf(hosts))).toEqual([]);
  });

  it('skips a section whose alerts are those of an earlier one', () => {
    const f = filler();
    // b shares the rack, the function group, the hardware group and the partition with a.
    const hosts = [
      host('a', { partitions: ['p1'] }),
      host('b', { partitions: ['p1'] }),
      host('c', { rack: 'r2', group: 'fn_c', hw: 'hw_c' }),
    ];
    const self = alert(1, { host: 'a', name: 'N' });
    const out = relatedAlerts(
      self,
      [self, alert(2, { host: 'b', name: 'X' }), alert(3, { host: 'c', name: 'N' }), ...f.alerts],
      hostsOf([...hosts, ...f.hosts])
    );
    // The same alert (fp2) under rack, group, hw and partition: listed once, under the rack.
    expect(out.map((s) => [s.label, s.alerts.map((a) => a.fp)])).toEqual([
      ['rack', ['fp2']],
      ['name', ['fp3']],
    ]);
  });

  it('skips a value carried by 90 % of the firing alerts', () => {
    // Nine of ten firing alerts sit in r1: the rack says nothing.
    const hosts = Array.from({ length: 10 }, (_, i) =>
      host(`h${i}`, { rack: i < 9 ? 'r1' : 'r2', group: `fn_${i}`, hw: `hw_${i}` })
    );
    const all = hosts.map((h, i) => alert(i, { host: h.name, name: `N${i}` }));
    const self = all[0] as Alert;
    expect(relatedAlerts(self, all, hostsOf(hosts))).toEqual([]);
    // With 8 of 10 it is listed.
    const eight = hosts.map((h, i) => (i < 8 ? h : { ...h, rack: 'r2' }));
    expect(relatedAlerts(self, all, hostsOf(eight)).map((s) => s.label)).toEqual(['rack']);
  });

  it('counts only firing alerts against the 90 % rule but lists every state', () => {
    const f = filler();
    const hosts = [host('a', { rack: 'r1' }), host('b', { rack: 'r1', group: 'fn_b', hw: 'hw_b' })];
    const self = alert(1, { host: 'a', name: 'N' });
    const sil = alert(2, { host: 'b', name: 'X', state: 'silenced' });
    const out = relatedAlerts(self, [self, sil, ...f.alerts], hostsOf([...hosts, ...f.hosts]));
    expect(out[0]?.alerts.map((a) => a.fp)).toEqual(['fp2']);
  });

  it('keeps 5 and counts all', () => {
    const f = filler();
    const hosts = Array.from({ length: 8 }, (_, i) =>
      host(`h${i}`, { rack: 'r1', group: `fn_${i}`, hw: `hw_${i}` })
    );
    const all = hosts.map((h, i) => alert(i, { host: h.name, name: `N${i}` }));
    const out = relatedAlerts(
      all[0] as Alert,
      [...all, ...f.alerts],
      hostsOf([...hosts, ...f.hosts])
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.total).toBe(7);
    // The list that Show all opens has the alert itself too.
    expect(out[0]?.all).toBe(8);
    expect(out[0]?.alerts.map((a) => a.fp)).toEqual(['fp7', 'fp6', 'fp5', 'fp4', 'fp3']);
  });

  it('gives one section per partition of the host, in the host order', () => {
    const f = filler();
    const hosts = [
      host('a', { partitions: ['p2', 'p1'], rack: 'r1', group: 'fn_a', hw: 'hw_a' }),
      host('b', { partitions: ['p1'], rack: 'r2', group: 'fn_b', hw: 'hw_b' }),
      host('c', { partitions: ['p2'], rack: 'r3', group: 'fn_c', hw: 'hw_c' }),
    ];
    const self = alert(1, { host: 'a', name: 'N' });
    const out = relatedAlerts(
      self,
      [self, alert(2, { host: 'b', name: 'X' }), alert(3, { host: 'c', name: 'Y' }), ...f.alerts],
      hostsOf([...hosts, ...f.hosts])
    );
    expect(out.map((s) => [s.label, s.value])).toEqual([
      ['partition', 'p2'],
      ['partition', 'p1'],
    ]);
  });

  it('an alert with no host has only the name section', () => {
    const f = filler();
    const self = alert(1, { host: null, name: 'N' });
    const out = relatedAlerts(
      self,
      [self, alert(2, { host: 'z0', name: 'N' }), alert(3, { host: null, name: 'X' }), ...f.alerts],
      hostsOf(f.hosts)
    );
    expect(out.map((s) => s.label)).toEqual(['name']);
    expect(out[0]?.alerts.map((a) => a.fp)).toEqual(['fp2']);
  });

  it('matches the alert itself by fingerprint, not by name and host', () => {
    const f = filler();
    const hosts = [host('a')];
    const self = alert(1, { host: 'a', name: 'N' });
    const twin = alert(2, { host: 'a', name: 'N' });
    const out = relatedAlerts(self, [self, twin, ...f.alerts], hostsOf([...hosts, ...f.hosts]));
    expect(out[0]?.alerts.map((a) => a.fp)).toEqual(['fp2']);
  });

  it('two hosts with no rack and no hardware share neither', () => {
    const f = filler();
    const hosts = [
      host('a', { rack: null, hw: null, group: 'fn_a' }),
      host('b', { rack: null, hw: null, group: 'fn_b' }),
    ];
    const self = alert(1, { host: 'a', name: 'N' });
    const other = alert(2, { host: 'b', name: 'X' });
    const all = hostsOf([...hosts, ...f.hosts]);
    expect(relatedAlerts(self, [self, other, ...f.alerts], all)).toEqual([]);
    // Nor does a label filter find them.
    expect(carriesLabel(self, 'hw', 'null', all)).toBe(false);
    expect(carriesLabel(self, 'rack', 'null', all)).toBe(false);
  });

  it('takes the rack from the alert before its host', () => {
    const f = filler();
    const hosts = [host('a', { rack: 'r1' }), host('b', { rack: 'r9', group: 'fn_b', hw: 'hw_b' })];
    const self = alert(1, { host: 'a', name: 'N', rack: 'r5' });
    const other = alert(2, { host: 'b', name: 'X', rack: 'r5' });
    const out = relatedAlerts(self, [self, other, ...f.alerts], hostsOf([...hosts, ...f.hosts]));
    expect(out.map((s) => [s.label, s.value])).toEqual([['rack', 'r5']]);
  });
});
