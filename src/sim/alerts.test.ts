import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import { createSimulatorSource } from './index';
import { expireSilence, silence } from './alerts';
import { RULES } from './rules';
import { serialize } from './serialize';
import { STEPS } from './steps';
import { createWorld, host, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// 2 hours of the whole cluster: a loaded machine once took more than Vitest's 5 s.
const LONG_RUN_TIMEOUT = 20_000;

const read = (w: World) => readWire(serialize(w, w.now), w.now);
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

  it('derives NodeDown for a node whose rack lost its power, whatever Slurm says, not for c330', () => {
    const w = createWorld(NOW);
    // Resumed during the outage, the node is in production again: it still runs nothing.
    host(w, 'c001').power = { state: 'bmc', detail: 'no route to host', lost: true };
    expect(host(w, 'c001').slurm).toMatchObject({ down: false, drain: false });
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
        'HostOutOfMemory/mg1/pending',
      ])
    );
  });

  it('opens with 11 alerts in 8 groups, none on c288', () => {
    const alerts = alertsOf(createWorld(NOW));
    expect(alerts).toHaveLength(11);
    expect(new Set(alerts.map((a) => a.name)).size).toBe(8);
    expect(alerts.filter((a) => a.host === 'c288')).toEqual([]);
  });

  it("fires the memory alert its rule's `for` after it started, 95 s after the demo opens", () => {
    const w = createWorld(NOW);
    const rule = RULES.find((r) => r.name === 'HostOutOfMemory' && r.labels.severity === 'warning');
    const started = find(w, 'HostOutOfMemory', 'mg1')!.since;
    expect(started).toBe(NOW - 205e3);
    expect(started + rule!.duration * 1000).toBe(NOW + 95e3);
    run(w, 94);
    expect(find(w, 'HostOutOfMemory', 'mg1')?.state).toBe('pending');
    run(w, 1);
    expect(find(w, 'HostOutOfMemory', 'mg1')).toMatchObject({
      state: 'firing',
      severity: 'warning',
      summary: 'Memory available below 10% on mg1',
      since: NOW + 95e3,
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
    // c001's rack loses its power, the BMC with it.
    host(w, 'c001').power = { state: 'bmc', detail: '', lost: true };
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
  // A silence of `hours` hours from the world clock, as a client sends it.
  const until = (w: World, hours: number) => w.now + hours * 3600e3;
  const COMMENT = 'checking the cooling';

  it('turns a firing alert into silenced, for the alertname and the host', () => {
    const w = createWorld(NOW);
    const target = find(w, 'NodeHighLoad', 'login3')!;
    silence(
      w,
      { alertname: target.name, hosts: [target.host!], endsAt: until(w, 2), comment: COMMENT },
      'jdoe'
    );
    expect(find(w, 'NodeHighLoad', 'login3')?.state).toBe('silenced');
    // Another host with the same alertname is not silenced.
    host(w, 'c001').power = { state: 'off', detail: '' };
    host(w, 'c002').power = { state: 'off', detail: '' };
    run(w, 1);
    silence(
      w,
      { alertname: 'NodeDown', hosts: ['c001'], endsAt: until(w, 1), comment: COMMENT },
      'jdoe'
    );
    expect(find(w, 'NodeDown', 'c001')?.state).toBe('silenced');
    expect(find(w, 'NodeDown', 'c002')?.state).toBe('firing');
  });

  it(
    'records the silence as Alertmanager does, with its comment, and lets it end',
    () => {
      const w = createWorld(NOW);
      const id = silence(
        w,
        { alertname: 'NodeHighLoad', hosts: ['login3'], endsAt: until(w, 2), comment: COMMENT },
        'jdoe'
      );
      const am = serialize(w, w.now).silences.find((s) => s.id === id)!;
      expect(am).toMatchObject({
        createdBy: 'jdoe',
        comment: COMMENT,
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
    },
    LONG_RUN_TIMEOUT
  );

  it('silences a pending alert, which fires silenced', () => {
    const w = createWorld(NOW);
    silence(
      w,
      { alertname: 'HostOutOfMemory', hosts: ['mg1'], endsAt: until(w, 1), comment: COMMENT },
      'jdoe'
    );
    expect(find(w, 'HostOutOfMemory', 'mg1')?.state).toBe('pending');
    run(w, 100);
    expect(find(w, 'HostOutOfMemory', 'mg1')?.state).toBe('silenced');
  });

  it('silences every alert of a host with a host matcher, and no other host', () => {
    const w = createWorld(NOW);
    host(w, 'c001').power = { state: 'off', detail: '' };
    run(w, 1);
    const onC001 = alertsOf(w).filter((a) => a.host === 'c001');
    expect(onC001.length).toBeGreaterThan(0);
    const others = alertsOf(w).filter((a) => a.host !== 'c001');
    silence(w, { hosts: ['c001'], endsAt: until(w, 2), comment: COMMENT }, 'jdoe');
    for (const a of alertsOf(w).filter((x) => x.host === 'c001')) {
      expect(a.state).toBe('silenced');
    }
    expect(alertsOf(w).filter((a) => a.host !== 'c001')).toEqual(others);
  });

  it('a silence on c301 and c302 mutes those hosts only, and never c3011', () => {
    const w = createWorld(NOW);
    // Alertmanager knows no inventory: an alert on c3011 is an alert like the others.
    const fires = {
      name: 'HostPhysicalComponentTooHot',
      severity: 'warning',
      summary: 'hot',
    } as const;
    for (const name of ['c301', 'c302', 'c303', 'c3011', 'c30']) {
      w.alerts.push({ ...fires, host: name, since: NOW, state: 'firing', derived: false });
    }
    silence(
      w,
      { alertname: fires.name, hosts: ['c301', 'c302'], endsAt: until(w, 1), comment: COMMENT },
      'jdoe'
    );
    const states = Object.fromEntries(
      alertsOf(w)
        .filter((a) => a.name === fires.name)
        // By label: two of them are no host of the inventory.
        .map((a) => [a.labels.host, a.state])
    );
    expect(states).toEqual({
      c301: 'silenced',
      c302: 'silenced',
      c303: 'firing',
      c3011: 'firing',
      c30: 'firing',
    });
  });

  it('one host serializes as an equal matcher, several as a regex', () => {
    const w = createWorld(NOW);
    const one = silence(w, { hosts: ['c017'], endsAt: until(w, 1), comment: COMMENT }, 'jdoe');
    const several = silence(
      w,
      { hosts: ['c301', 'c302'], endsAt: until(w, 1), comment: COMMENT },
      'jdoe'
    );
    const matchers = (id: string) =>
      serialize(w, w.now).silences.find((s) => s.id === id)!.matchers;
    expect(matchers(one)).toEqual([{ name: 'host', value: 'c017', isRegex: false, isEqual: true }]);
    expect(matchers(several)).toEqual([
      { name: 'host', value: 'c301|c302', isRegex: true, isEqual: true },
    ]);
  });

  it('refuses an endsAt in the past and an empty comment', () => {
    const w = createWorld(NOW);
    const ok = { alertname: 'NodeHighLoad', hosts: ['login3'], endsAt: until(w, 2), comment: 'c' };
    const before = structuredClone(serialize(w, w.now).silences);
    expect(() => silence(w, { ...ok, endsAt: NOW - 1 }, 'jdoe')).toThrow(/endsAt/);
    expect(() => silence(w, { ...ok, endsAt: NOW }, 'jdoe')).toThrow(/endsAt/);
    expect(() => silence(w, { ...ok, endsAt: Number.NaN }, 'jdoe')).toThrow(/endsAt/);
    // After now, but no date: Alertmanager's wire could not write it.
    expect(() => silence(w, { ...ok, endsAt: Infinity }, 'jdoe')).toThrow(/endsAt/);
    expect(() => silence(w, { ...ok, comment: '' }, 'jdoe')).toThrow(/comment/i);
    expect(() => silence(w, { ...ok, comment: '  ' }, 'jdoe')).toThrow(/comment/i);
    // No matcher at all, or no user.
    expect(() => silence(w, { endsAt: ok.endsAt, comment: 'c' }, 'jdoe')).toThrow(/matcher/i);
    expect(() => silence(w, ok, ' ')).toThrow(/user/i);
    expect(serialize(w, w.now).silences).toEqual(before);
    // A refusal draws no random number: the next silence takes the id a fresh world gives.
    const fresh = createWorld(NOW);
    expect(silence(w, ok, 'jdoe')).toBe(silence(fresh, ok, 'jdoe'));
  });

  it('refuses a node list that names no node, whatever the alertname', () => {
    const w = createWorld(NOW);
    const before = structuredClone(serialize(w, w.now).silences);
    const revision = w.bbui.revision;
    const end = { endsAt: until(w, 1), comment: 'c' };
    // Dropped, the empty list would leave the alertname alone: NodeDown silenced on every host.
    expect(() => silence(w, { alertname: 'NodeDown', hosts: [], ...end }, 'jdoe')).toThrow(/node/);
    expect(() => silence(w, { alertname: 'NodeDown', hosts: [''], ...end }, 'jdoe')).toThrow(
      /node/
    );
    expect(() => silence(w, { hosts: [], ...end }, 'jdoe')).toThrow(/node/);
    expect(serialize(w, w.now).silences).toEqual(before);
    expect(w.bbui.revision).toBe(revision);
    expect(find(w, 'NodeDown', 'c212')?.state).toBe('firing');
    // The same draw: the next silence takes the id a fresh world gives.
    const ok = { alertname: 'NodeDown', hosts: ['c212'], ...end };
    expect(silence(w, ok, 'jdoe')).toBe(silence(createWorld(NOW), ok, 'jdoe'));
  });
});

describe('expireSilence', () => {
  const LOGIN3_2H = {
    alertname: 'NodeHighLoad',
    hosts: ['login3'],
    endsAt: NOW + 2 * 3600e3,
    comment: 'c',
  };

  it('fires the alert again at once and keeps the silence as expired', () => {
    const w = createWorld(NOW);
    const id = silence(w, LOGIN3_2H, 'jdoe');
    run(w, 5);
    expireSilence(w, id);
    expect(find(w, 'NodeHighLoad', 'login3')?.state).toBe('firing');
    expect(serialize(w, w.now).silences.find((s) => s.id === id)?.status.state).toBe('expired');
  });

  it('throws for an unknown or an already expired silence', () => {
    const w = createWorld(NOW);
    expect(() => expireSilence(w, 'nope')).toThrow(/silence/i);
    const id = silence(w, LOGIN3_2H, 'jdoe');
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
    expect(nodeDown(source)[0].title).toBe('NodeDown: 32 alerts, one notification');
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
    source.act.silence(
      { alertname: 'NodeDown', hosts: ['c001'], endsAt: NOW + 3600e3, comment: 'c' },
      'jdoe'
    );
    const silenced = source
      .getSnapshot()
      .alerts.find((a) => a.name === 'NodeDown' && a.host === 'c001')!;
    expect(silenced.state).toBe('silenced');
    vi.advanceTimersByTime(20_000);
    expect(nodeDown(source)).toEqual([]);
    expect(source.getSnapshot().events.filter((e) => e.kind === 'Firing')).toEqual([]);
  });

  it('a silence linked to the maintenance of c[211-212] ends with it, at the next tick', () => {
    const source = start();
    const nodeDown = () =>
      source.getSnapshot().alerts.find((a) => a.name === 'NodeDown' && a.host === 'c212')!;
    const id = source.act.silence(
      { hosts: ['c211', 'c212'], endsAt: NOW + 7 * 86_400_000, comment: 'rack r07 rework' },
      'jdoe'
    );
    void source.store.linkSilence(id, ['c211', 'c212']);
    expect(nodeDown().state).toBe('silenced');
    source.act.maintStop(['c211', 'c212'], 'rework done', 'jdoe');
    vi.advanceTimersByTime(5000);
    expect(source.getSnapshot().silences.find((s) => s.id === id)?.state).toBe('expired');
    // c212 is still off: its NodeDown notifies again.
    expect(nodeDown().state).toBe('firing');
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
      'HostOutOfMemory firing'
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
