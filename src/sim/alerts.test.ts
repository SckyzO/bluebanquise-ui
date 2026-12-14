import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromWire } from '../data/normalize';
import { createSimulatorSource } from './index';
import { INVENTORY } from './inventory';
import { expireSilence, silence } from './alerts';
import { serialize } from './serialize';
import { STEPS } from './steps';
import { createWorld, host, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

const read = (w: World) => fromWire(serialize(w, w.now), INVENTORY, w.now, 1);
const alertsOf = (w: World) => read(w).alerts;
const find = (w: World, name: string, hostName: string | null) =>
  alertsOf(w).find((a) => a.name === name && a.host === hostName);
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds; i++) tick(w, w.now + 1000, STEPS);
};

describe('computeAlerts', () => {
  it('derives the host error, BMC and NodeDown alerts from the world, with the rack label', () => {
    const w = createWorld(NOW);
    expect(find(w, 'BlueBanquiseHostError', 'c017')).toMatchObject({
      state: 'firing',
      severity: 'critical',
      summary: 'c017: failed ssh_check_dmesg_errors',
    });
    expect(find(w, 'NodeBMCUnreachable', 'c330')).toMatchObject({
      state: 'firing',
      severity: 'warning',
    });
    expect(find(w, 'NodeDown', 'c212')).toMatchObject({
      state: 'firing',
      severity: 'critical',
      rack: host(w, 'c212').inv.rack,
    });
    expect(find(w, 'NodeDown', 'c001')).toBeUndefined();
  });

  it('derives NodeDown for a node whose BMC is gone and which Slurm lost, not for c330', () => {
    const w = createWorld(NOW);
    host(w, 'c001').power = { state: 'bmc', detail: 'no route to host' };
    host(w, 'c001').slurm!.down = true;
    run(w, 1);
    expect(find(w, 'NodeDown', 'c001')).toMatchObject({ state: 'firing', severity: 'critical' });
    expect(find(w, 'NodeDown', 'c330')).toBeUndefined();
    expect(find(w, 'NodeBMCUnreachable', 'c330')).toBeDefined();
  });

  it('has the static alerts of the baseline, one of them pending', () => {
    const names = alertsOf(createWorld(NOW)).map((a) => `${a.name}/${a.host}/${a.state}`);
    expect(names).toEqual(
      expect.arrayContaining([
        'LustreOSTSpaceLow/io11/firing',
        'NodeHighLoad/login3/firing',
        'SlurmNodesDrainedLong/null/firing',
        'NodeClockSkew/svc4/silenced',
        'NodeMemoryPressure/c288/pending',
      ])
    );
  });

  it('fires a pending alert at its fireAt', () => {
    const w = createWorld(NOW);
    run(w, 90);
    expect(find(w, 'NodeMemoryPressure', 'c288')?.state).toBe('pending');
    run(w, 10);
    expect(find(w, 'NodeMemoryPressure', 'c288')).toMatchObject({
      state: 'firing',
      since: expect.any(Number),
    });
  });

  it('keeps the since of an alert while it lasts, and drops it when its cause is gone', () => {
    const w = createWorld(NOW);
    host(w, 'c001').power = { state: 'off', detail: '' };
    run(w, 3);
    const since = find(w, 'NodeDown', 'c001')?.since;
    expect(since).toBe(NOW + 1000);
    run(w, 5);
    expect(find(w, 'NodeDown', 'c001')?.since).toBe(since);
    host(w, 'c001').power = { state: 'on', detail: '' };
    run(w, 1);
    expect(find(w, 'NodeDown', 'c001')).toBeUndefined();
  });

  it('inhibits the host error and BMC alerts of a host whose NodeDown fires', () => {
    const w = createWorld(NOW);
    host(w, 'c017').power = { state: 'off', detail: '' };
    run(w, 1);
    expect(find(w, 'NodeDown', 'c017')?.state).toBe('firing');
    expect(find(w, 'BlueBanquiseHostError', 'c017')?.state).toBe('inhibited');
  });

  it('does not inhibit the host error of a host that Slurm marks down but has no NodeDown', () => {
    const w = createWorld(NOW);
    expect(host(w, 'c145').slurm?.down).toBe(true);
    expect(find(w, 'NodeDown', 'c145')).toBeUndefined();
    expect(find(w, 'BlueBanquiseHostError', 'c145')?.state).toBe('firing');
  });

  it('does not inhibit the NodeDown of a host in maintenance', () => {
    const w = createWorld(NOW);
    expect(host(w, 'c212').sup.maintenance).not.toBeNull();
    expect(find(w, 'NodeDown', 'c212')?.state).toBe('firing');
  });

  it('names the BMC in NodeDown only when the BMC is gone', () => {
    const w = createWorld(NOW);
    // c212: switched off, the BMC answers.
    expect(find(w, 'NodeDown', 'c212')?.summary).toBe('c212 is not answering (node_exporter down)');
    // c001 loses its BMC and Slurm marks it down.
    host(w, 'c001').power = { state: 'bmc', detail: '' };
    host(w, 'c001').slurm!.down = true;
    run(w, 1);
    expect(find(w, 'NodeDown', 'c001')?.summary).toBe(
      'c001 is not answering (node_exporter down, BMC unreachable)'
    );
  });

  it('is deterministic', () => {
    const a = createWorld(NOW);
    const b = createWorld(NOW);
    run(a, 120);
    run(b, 120);
    expect(alertsOf(a)).toEqual(alertsOf(b));
  });
});

describe('silence', () => {
  it('turns a firing alert into silenced, for the alertname and the host', () => {
    const w = createWorld(NOW);
    const target = find(w, 'NodeHighLoad', 'login3')!;
    silence(w, { alertname: target.name, host: target.host! }, 2, 'jdoe');
    expect(find(w, 'NodeHighLoad', 'login3')?.state).toBe('silenced');
    // Another host with the same alertname is not silenced.
    host(w, 'c001').power = { state: 'off', detail: '' };
    host(w, 'c002').power = { state: 'off', detail: '' };
    run(w, 1);
    silence(w, { alertname: 'NodeDown', host: 'c001' }, 1, 'jdoe');
    expect(find(w, 'NodeDown', 'c001')?.state).toBe('silenced');
    expect(find(w, 'NodeDown', 'c002')?.state).toBe('firing');
  });

  it('records the silence as Alertmanager does, and lets it end', () => {
    const w = createWorld(NOW);
    const id = silence(w, { alertname: 'NodeHighLoad', host: 'login3' }, 2, 'jdoe');
    const am = serialize(w, w.now).silences.find((s) => s.id === id)!;
    expect(am).toMatchObject({
      createdBy: 'jdoe',
      comment: 'silenced from BlueBanquise UI',
      status: { state: 'active' },
      startsAt: new Date(NOW).toISOString(),
      endsAt: new Date(NOW + 2 * 3600e3).toISOString(),
    });
    expect(am.matchers).toEqual([
      { name: 'alertname', value: 'NodeHighLoad', isRegex: false, isEqual: true },
      { name: 'host', value: 'login3', isRegex: false, isEqual: true },
    ]);
    run(w, 2 * 3600 + 1);
    expect(find(w, 'NodeHighLoad', 'login3')?.state).toBe('firing');
  });

  it('silences a pending alert, which fires silenced', () => {
    const w = createWorld(NOW);
    silence(w, { alertname: 'NodeMemoryPressure', host: 'c288' }, 1, 'jdoe');
    expect(find(w, 'NodeMemoryPressure', 'c288')?.state).toBe('pending');
    run(w, 100);
    expect(find(w, 'NodeMemoryPressure', 'c288')?.state).toBe('silenced');
  });

  it('silences every alert of a host with a host matcher, and no other host', () => {
    const w = createWorld(NOW);
    host(w, 'c001').power = { state: 'off', detail: '' };
    run(w, 1);
    const onC001 = alertsOf(w).filter((a) => a.host === 'c001');
    expect(onC001.length).toBeGreaterThan(0);
    const others = alertsOf(w).filter((a) => a.host !== 'c001');
    silence(w, { host: 'c001' }, 2, 'jdoe');
    for (const a of alertsOf(w).filter((x) => x.host === 'c001')) {
      expect(a.state).toBe('silenced');
    }
    expect(alertsOf(w).filter((a) => a.host !== 'c001')).toEqual(others);
  });

  it('records a host silence with the host matcher alone', () => {
    const w = createWorld(NOW);
    const id = silence(w, { host: 'c017' }, 1, 'jdoe');
    const am = serialize(w, w.now).silences.find((s) => s.id === id)!;
    expect(am.matchers).toEqual([{ name: 'host', value: 'c017', isRegex: false, isEqual: true }]);
  });

  it('changes nothing and throws for no matcher, a bad duration or no user', () => {
    const w = createWorld(NOW);
    const m = { alertname: 'NodeHighLoad', host: 'login3' };
    const before = structuredClone(serialize(w, w.now).silences);
    expect(() => silence(w, {}, 2, 'jdoe')).toThrow(/matcher/i);
    expect(() => silence(w, { host: '' }, 2, 'jdoe')).toThrow(/matcher/i);
    expect(() => silence(w, m, 0, 'jdoe')).toThrow(/hours/i);
    expect(() => silence(w, m, -1, 'jdoe')).toThrow(/hours/i);
    expect(() => silence(w, m, Number.NaN, 'jdoe')).toThrow(/hours/i);
    expect(() => silence(w, m, 2, ' ')).toThrow(/user/i);
    expect(serialize(w, w.now).silences).toEqual(before);
  });
});

describe('expireSilence', () => {
  it('fires the alert again at once and keeps the silence as expired', () => {
    const w = createWorld(NOW);
    const id = silence(w, { alertname: 'NodeHighLoad', host: 'login3' }, 2, 'jdoe');
    run(w, 5);
    expireSilence(w, id);
    expect(find(w, 'NodeHighLoad', 'login3')?.state).toBe('firing');
    expect(serialize(w, w.now).silences.find((s) => s.id === id)?.status.state).toBe('expired');
  });

  it('throws for an unknown or an already expired silence', () => {
    const w = createWorld(NOW);
    expect(() => expireSilence(w, 'nope')).toThrow(/silence/i);
    const id = silence(w, { alertname: 'NodeHighLoad', host: 'login3' }, 2, 'jdoe');
    expireSilence(w, id);
    expect(() => expireSilence(w, id)).toThrow(/expired/i);
  });
});

describe('alerts through the source', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const names = (n = 32) =>
    Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
  const start = () => {
    const source = createSimulatorSource();
    source.subscribe(() => {});
    return source;
  };
  const nodeDown = (s: ReturnType<typeof start>) =>
    s.getSnapshot().notifications.filter((n) => n.title.startsWith('NodeDown'));

  it('32 NodeDown alerts within 3 s give one notification', () => {
    const source = start();
    source.act.power(names(), 'off', 'jdoe');
    // Two batches of 16 hosts, 1.3 s and 2.6 s after the request.
    vi.advanceTimersByTime(3000);
    const firing = source
      .getSnapshot()
      .alerts.filter((a) => a.name === 'NodeDown' && a.state === 'firing');
    // The 32 hosts, and c212, off since the baseline.
    expect(firing.map((a) => a.host)).toEqual(expect.arrayContaining(names()));
    expect(firing).toHaveLength(33);
    expect(nodeDown(source)).toEqual([]);
    vi.advanceTimersByTime(10_000);
    expect(nodeDown(source)).toHaveLength(1);
    expect(nodeDown(source)[0].title).toBe('NodeDown · 32 alerts, one notification');
    expect(source.getSnapshot().events.filter((e) => e.kind === 'Firing')).toHaveLength(1);
  });

  it('a silenced alert is "silenced", not firing, and does not notify', () => {
    const source = start();
    source.act.power(['c001'], 'off', 'jdoe');
    vi.advanceTimersByTime(2000);
    const down = source
      .getSnapshot()
      .alerts.find((a) => a.name === 'NodeDown' && a.host === 'c001')!;
    expect(down.state).toBe('firing');
    source.act.silence({ alertname: 'NodeDown', host: 'c001' }, 1, 'jdoe');
    const silenced = source
      .getSnapshot()
      .alerts.find((a) => a.name === 'NodeDown' && a.host === 'c001')!;
    expect(silenced.state).toBe('silenced');
    vi.advanceTimersByTime(20_000);
    expect(nodeDown(source)).toEqual([]);
    expect(source.getSnapshot().events.filter((e) => e.kind === 'Firing')).toEqual([]);
  });

  it('a resolved alert writes a Resolved event', () => {
    const source = start();
    source.act.power(['c001'], 'off', 'jdoe');
    vi.advanceTimersByTime(10_000);
    source.act.power(['c001'], 'on', 'jdoe');
    vi.advanceTimersByTime(3000);
    const resolved = source.getSnapshot().events.filter((e) => e.kind === 'Resolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      host: 'c001',
      src: 'alertmanager',
      text: 'NodeDown resolved on c001',
    });
  });

  it('notifies when the pending alert fires, and ends a silence on request', () => {
    const source = start();
    vi.advanceTimersByTime(110_000);
    expect(source.getSnapshot().notifications.map((n) => n.title)).toContain(
      'NodeMemoryPressure firing'
    );
    const svc4 = source.getSnapshot().alerts.find((a) => a.name === 'NodeClockSkew')!;
    expect(svc4.state).toBe('silenced');
    const [active] = source.getSnapshot().silences.filter((s) => s.state === 'active');
    source.act.expireSilence(active.id);
    expect(source.getSnapshot().alerts.find((a) => a.name === 'NodeClockSkew')?.state).toBe(
      'firing'
    );
    expect(source.getSnapshot().silences.find((s) => s.id === active.id)?.state).toBe('expired');
  });
});
