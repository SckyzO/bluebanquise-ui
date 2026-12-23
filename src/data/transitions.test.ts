import { describe, expect, it } from 'vitest';
import type { Alert } from './model';
import { alertKey, alertTransitions } from './transitions';

const alert = (name: string, host: string | null, state: Alert['state'], fp = 'fp'): Alert => ({
  fp,
  name,
  severity: 'warning',
  host,
  summary: '',
  since: 0,
  state,
  labels: { alertname: name },
});

describe('alertKey', () => {
  it('stays the same when a pending alert fires and its fp changes', () => {
    const pending = alert('NodeMemoryPressure', 'c288', 'pending', 'alertname=NodeMemoryPressure');
    const firing = alert('NodeMemoryPressure', 'c288', 'firing', '9f2c4e8a1b7d3056');
    expect(alertKey(pending)).toBe(alertKey(firing));
  });

  it('tells two hosts, and a host from no host, apart', () => {
    const keys = [
      alert('NodeDown', 'c001', 'firing'),
      alert('NodeDown', 'c002', 'firing'),
      alert('NodeDown', null, 'firing'),
    ];
    expect(new Set(keys.map(alertKey)).size).toBe(3);
  });

  it('tells two machines outside the inventory apart by their instance, pending or firing', () => {
    const on = (instance: string, state: Alert['state']): Alert => ({
      ...alert('TargetDown', null, state),
      labels: { alertname: 'TargetDown', instance },
    });
    expect(alertKey(on('sw1:9116', 'firing'))).not.toBe(alertKey(on('sw2:9116', 'firing')));
    expect(alertKey(on('sw1:9116', 'pending'))).toBe(alertKey(on('sw1:9116', 'firing')));
  });

  it('does not take a machine outside the inventory for the host of the same name', () => {
    const outside = {
      ...alert('TargetDown', null, 'firing'),
      labels: { alertname: 'TargetDown', host: 'old', instance: 'c001' },
    };
    expect(alertKey(outside)).not.toBe(alertKey(alert('TargetDown', 'c001', 'firing')));
  });
});

describe('alertTransitions', () => {
  const down = alert('NodeDown', 'c001', 'firing');

  it('an alert that appears firing, or leaves pending for firing, has fired', () => {
    const pending = alert('NodeMemoryPressure', 'c288', 'pending');
    const firing = alert('NodeMemoryPressure', 'c288', 'firing', 'other-fp');
    expect(alertTransitions([], [down]).fired).toEqual([down]);
    expect(alertTransitions([pending], [firing]).fired).toEqual([firing]);
  });

  it('an alert that stays firing, or appears pending, has not', () => {
    expect(alertTransitions([down], [down]).fired).toEqual([]);
    expect(alertTransitions([], [alert('NodeMemoryPressure', 'c288', 'pending')]).fired).toEqual(
      []
    );
  });

  it('a firing alert that is gone has resolved; a silenced or pending one that is gone has not', () => {
    expect(alertTransitions([down], []).resolved).toEqual([down]);
    expect(alertTransitions([alert('NodeDown', 'c001', 'silenced')], []).resolved).toEqual([]);
    expect(alertTransitions([alert('NodeDown', 'c001', 'inhibited')], []).resolved).toEqual([]);
    expect(alertTransitions([alert('NodeDown', 'c001', 'pending')], []).resolved).toEqual([]);
  });

  it('silencing is not a resolution, and a silence that ends fires the alert again', () => {
    const silenced = alert('NodeDown', 'c001', 'silenced');
    expect(alertTransitions([down], [silenced])).toEqual({ fired: [], resolved: [] });
    expect(alertTransitions([silenced], [down])).toEqual({ fired: [down], resolved: [] });
  });

  it('merges alerts with the same key: one firing and one pending is one firing alert, every read', () => {
    const firing = alert('NodeFilesystemFull', 'c001', 'firing', 'am-fp');
    const pending = alert('NodeFilesystemFull', 'c001', 'pending', 'labels');
    const reads = [firing, pending];
    expect(alertTransitions([], reads).fired).toEqual([firing]);
    // The pending alert comes after the firing one in both reads: nothing fires again.
    expect(alertTransitions(reads, reads)).toEqual({ fired: [], resolved: [] });
    expect(alertTransitions(reads, reads)).toEqual({ fired: [], resolved: [] });
  });

  it('resolves a colliding pair only when both are gone, once', () => {
    const a = alert('NodeFilesystemFull', 'c001', 'firing', 'fp-a');
    const b = alert('NodeFilesystemFull', 'c001', 'firing', 'fp-b');
    // One of the two resolves, the other stays: the logical alert is still firing.
    expect(alertTransitions([a, b], [b])).toEqual({ fired: [], resolved: [] });
    expect(alertTransitions([a, b], [])).toEqual({ fired: [], resolved: [a] });
  });

  it('an alert whose host changes under the same fingerprint has neither fired nor resolved', () => {
    const named = alert('TargetDown', 'prometheus', 'firing', 'am-fp');
    const hostless = alert('TargetDown', null, 'firing', 'am-fp');
    expect(alertTransitions([named], [hostless])).toEqual({ fired: [], resolved: [] });
    expect(alertTransitions([hostless], [named])).toEqual({ fired: [], resolved: [] });
    // Another alert, on no host: the first one is gone.
    const other = alert('TargetDown', null, 'firing', 'other-fp');
    expect(alertTransitions([named], [other])).toEqual({ fired: [other], resolved: [named] });
  });
});
