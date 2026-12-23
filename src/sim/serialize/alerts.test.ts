import { describe, expect, it } from 'vitest';
import { STEPS } from '../steps';
import { createWorld, tick, type World } from '../world';
import { amAlerts, promAlerts } from './alerts';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MINUTE = 60_000;

const iso = (ms: number) => new Date(ms).toISOString();
const find = (w: World, name: string) =>
  promAlerts(w).data.alerts.find((a) => a.labels.alertname === name);

describe('the activeAt of an alert, when its condition began', () => {
  it('is the start of a pending alert, and stays once it fires', () => {
    const w = createWorld(NOW);
    const activeAt = iso(NOW - 205e3);
    expect(find(w, 'HostOutOfMemory')).toMatchObject({ state: 'pending', activeAt });
    for (let i = 0; i < 95; i++) tick(w, w.now + 1000, STEPS);
    expect(find(w, 'HostOutOfMemory')).toMatchObject({ state: 'firing', activeAt });
    // Alertmanager has the time it fired.
    const received = amAlerts(w, w.now).find((a) => a.labels.alertname === 'HostOutOfMemory');
    expect(received!.startsAt).toBe(iso(NOW + 95e3));
  });

  it("is the `for` of a firing alert's rule before it fired", () => {
    const w = createWorld(NOW);
    // It has fired for 18 minutes, after 5 above.
    expect(find(w, 'NodeHighLoad')).toMatchObject({
      state: 'firing',
      activeAt: iso(NOW - 23 * MINUTE),
    });
    // A rule with no `for` fires at once.
    expect(find(w, 'SlurmNodesDrainedLong')).toMatchObject({
      state: 'firing',
      activeAt: iso(NOW - 20 * 60 * MINUTE),
    });
  });

  it('is when it fired, for an alert no rule raises', () => {
    const w = createWorld(NOW);
    // The rule of this name is a warning.
    w.alerts.find((a) => a.name === 'NodeHighLoad')!.severity = 'critical';
    expect(find(w, 'NodeHighLoad')?.activeAt).toBe(iso(NOW - 18 * MINUTE));
  });
});
