import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isOwnActionName } from '../data/actionNames';
import { PACK_SCRIPTS } from '../data/checks';
import type { LogQuery } from '../data/logQuery';
import { wholeDetail } from '../data/fixtures/hosts';
import type { ConsoleRead, JournalQuery, LogLine } from '../data/model';
import { expand } from '../data/nodeset';
import type { PlanInput } from '../data/plans';
import type { DataSource } from '../data/source';
import { HOUR } from '../data/validate';
import { recordAction } from './bbui';
import { alertsDay } from './alertsDay';
import { createSimulatorSource } from './index';
import { cancelPlan, createPlan, startPlanNow } from './planner';
import { boardOf } from './serialize/bbui';
import { STEPS } from './steps';
import { advance, after, createWorld, stopPrometheus, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
// A new world's first store id: the seeds take those before it.
const FIRST = createWorld(NOW).bbui.nextId;

// The world time of every tick the source runs.
const { ticks } = vi.hoisted(() => ({ ticks: [] as number[] }));
vi.mock('./world', async (importOriginal) => {
  const world = await importOriginal<typeof import('./world')>();
  return {
    ...world,
    tick: (...args: Parameters<typeof world.tick>) => {
      ticks.push(args[1]);
      world.tick(...args);
    },
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  ticks.length = 0;
});

// The real timers fire late by `ms`: the system clock moves, the fake timers move with it.
const late = (ms: number) => vi.setSystemTime(Date.now() + ms);

afterEach(() => {
  vi.useRealTimers();
});

// Tests that run the cluster for minutes of simulated time: slower than 5 s on a CI core.
const SLOW = 30_000;

describe('createSimulatorSource', () => {
  it('keeps the same snapshot between ticks and gives a new one after a tick', () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const first = source.getSnapshot();
    expect(first.now).toBe(NOW);

    vi.advanceTimersByTime(999);
    expect(source.getSnapshot()).toBe(first);
    expect(listener).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    const second = source.getSnapshot();
    expect(second).not.toBe(first);
    expect(second.now).toBe(NOW + 1000);
    expect(source.getSnapshot()).toBe(second);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('builds the snapshot from the wire formats of the world', () => {
    const snapshot = createSimulatorSource().getSnapshot();
    expect(snapshot.hosts).toHaveLength(488);
    expect(snapshot.hosts.find((h) => h.name === 'c017')).toMatchObject({
      latched: true,
      fed: 'maintenance',
      hiddenError: true,
    });
    expect(snapshot.hosts.find((h) => h.name === 'c211')).toMatchObject({
      slurm: 'drain',
      slurmReason: '[jdoe] DIMM B2 swap',
    });
    expect(snapshot.hosts.find((h) => h.name === 'c001')?.slurmReason).toBe('');
    expect(snapshot.sources.slurm).toMatchObject({ refresh: 30 });
    expect(snapshot.sources.loki).toMatchObject({ asOf: NOW });
    expect(snapshot.events.length).toBeGreaterThan(0);
    expect(snapshot.actions).toHaveLength(3);
  });

  it('runs work scheduled between two ticks when it is due', () => {
    const world = createWorld(NOW);
    let ranAt = 0;
    after(world, 160, (w) => (ranAt = w.now));
    const source = createSimulatorSource(world);
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);

    vi.advanceTimersByTime(159);
    expect(ranAt).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ranAt).toBe(NOW + 160);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().now).toBe(NOW + 160);
    unsubscribe();
  });

  it('stops ticking when the last listener leaves, and leaves no timer behind', () => {
    const source = createSimulatorSource();
    const a = source.subscribe(() => {});
    const b = source.subscribe(() => {});
    a();
    vi.advanceTimersByTime(1000);
    expect(source.getSnapshot().now).toBe(NOW + 1000);
    b();
    expect(vi.getTimerCount()).toBe(0);
    const before = source.getSnapshot();
    vi.advanceTimersByTime(5000);
    expect(source.getSnapshot()).toBe(before);
  });

  it('gives every part of a host, or null for a host it does not know', () => {
    const source = createSimulatorSource();
    const read = { asOf: NOW, failure: null };
    expect(source.hostDetail('c330')).toMatchObject({
      status: 'ready',
      host: { name: 'c330', power: 'bmc' },
      inventory: { group: 'fn_compute', rack: 'r11', bmcIp: '10.30.5.80' },
      supervision: { probes: expect.any(Array), config: expect.any(Object) },
      store: { claim: null },
      reads: { supervision: read, events: read, config: read, inventory: read, store: read },
    });
    expect(source.hostDetail('zz9')).toBeNull();
  });

  it('gives the events of a host as the snapshot has them', () => {
    const source = createSimulatorSource();
    const { events } = wholeDetail(source.hostDetail('c017'));
    expect(events.length).toBeGreaterThan(0);
    expect(events).toEqual(source.getSnapshot().events.filter((e) => e.host === 'c017'));
  });

  it('answers a range query for a host series and for a cluster series', async () => {
    const source = createSimulatorSource();
    const { now } = source.getSnapshot();
    const ask = (metric: 'cpu' | 'powerW', host: string) =>
      source.queryRange({ metric, host, start: now - 900_000, end: now, stepMs: 5000 });
    const power = await ask('powerW', 'c001');
    expect(power.name).toBe('ipmi_dcmi_power_consumption_watts');
    expect((await ask('cpu', 'c001')).points).toHaveLength(180);
    const ratio = {
      metric: 'cpuAllocRatio',
      start: now - 1_800_000,
      end: now,
      stepMs: 5000,
    } as const;
    expect((await source.queryRange(ratio)).points).toHaveLength(360);
    // c330 has a BMC that does not answer: no power sample, the node exporter still answers.
    expect((await ask('powerW', 'c330')).points).toEqual([]);
    expect((await ask('cpu', 'c330')).points).toHaveLength(180);
  });

  it('gives the last probe pass of a host with its detail, and its maintenance', () => {
    const source = createSimulatorSource();
    const { supervision } = wholeDetail(source.hostDetail('c017'));
    expect(supervision.lastProbe).not.toBeNull();
    expect(supervision.maintenance).toBeNull();
    expect(supervision.probes[0]).toMatchObject({ id: 'ssh', ok: true });
    const failed = supervision.probes.filter((p) => p.ok === false);
    expect(failed.map((p) => p.id)).toEqual(['ssh_check_dmesg_errors']);
    expect(failed[0]?.output).not.toBe('');
    source.act.maintStart(['c017'], 'disk swap', 'jdoe');
    expect(wholeDetail(source.hostDetail('c017')).supervision.maintenance).toMatchObject({
      by: 'jdoe',
      reason: 'disk swap',
    });
  });

  it('gives the probe configuration of a host, read once for each world', () => {
    const source = createSimulatorSource();
    const config = () => wholeDetail(source.hostDetail('g042')).supervision.config;
    const first = config();
    expect(first.groups.map((g) => g.name)).toEqual([
      'fn_gpu',
      'hw_dell_xe8640',
      'os_rocky9',
      'rack_g03',
    ]);
    expect(config()).toBe(first);
    // Each host has its own.
    expect(
      wholeDetail(source.hostDetail('c001')).supervision.config.groups.map((g) => g.name)
    ).toEqual(['fn_compute', 'hw_supermicro_as2125', 'os_rocky9']);
    source.director.reset();
    expect(config()).not.toBe(first);
    expect(config()).toEqual(first);
  });

  // The rule that makes the list of a pass is written twice: passOf in the simulator, the
  // normalizer of the host page from the configuration.
  it('lists on a host the checks a pass runs, with their arguments, in every function group', () => {
    const source = createSimulatorSource();
    const world = createWorld(NOW);
    const hosts = [...new Map(world.hosts.map((h) => [h.inv.group, h])).values()];
    expect(hosts).toHaveLength(6);
    const list = (checks: { id: string; args: string }[]) =>
      checks.map(({ id, args }) => ({ id, args }));
    for (const h of hosts) {
      const name = h.inv.name;
      expect(list(wholeDetail(source.hostDetail(name)).supervision.probes), name).toEqual(
        list(h.checks.probes)
      );
    }
  });

  describe('the console', () => {
    /** Follows c001 and keeps what it was told. */
    function follow() {
      const source = createSimulatorSource();
      const reads: ConsoleRead[] = [];
      const stop = source.tailConsole('c001', (read) => reads.push(read));
      return { source, reads, stop };
    }

    it('gives the log in the call, then the time of each answer while nothing is written', () => {
      const { reads, stop } = follow();
      expect(reads).toHaveLength(1);
      expect(reads[0]).toMatchObject({ asOf: NOW, failure: null });
      expect(reads[0].lines.at(-1)!.text).toMatch(/^[\d-]{10} [\d:]{8} c001 login: $/);
      vi.advanceTimersByTime(10_000);
      expect(reads.at(-1)!.asOf).toBe(NOW + 10_000);
      for (const { lines } of reads) expect(lines).toBe(reads[0].lines);
      stop();
    });

    it('goes on as lines are written, each under its id, with nobody else listening', () => {
      const { source, reads, stop } = follow();
      source.act.power(['c001'], 'reset', 'jdoe');
      vi.advanceTimersByTime(10_000);
      expect(reads.length).toBeGreaterThan(2);
      const last = reads.at(-1)!;
      expect(last.lines.length).toBeGreaterThan(reads[0].lines.length);
      expect(last.lines.slice(0, reads[0].lines.length)).toEqual(reads[0].lines);
      expect(new Set(last.lines.map((l) => l.id)).size).toBe(last.lines.length);
      expect(last.asOf).toBeGreaterThan(NOW);
      stop();
    });

    it('says nothing once stopped, and leaves no timer behind', () => {
      const { source, reads, stop } = follow();
      stop();
      expect(vi.getTimerCount()).toBe(0);
      const unsubscribe = source.subscribe(() => {});
      source.act.power(['c001'], 'reset', 'jdoe');
      vi.advanceTimersByTime(10_000);
      expect(reads).toHaveLength(1);
      unsubscribe();
    });

    it('leaves no timer behind a listener that stops inside its own call', () => {
      const source = createSimulatorSource();
      let calls = 0;
      const stop = source.tailConsole('c001', () => {
        calls += 1;
        // The first call comes before there is a way to stop.
        if (calls === 2) stop();
      });
      vi.advanceTimersByTime(1_000);
      expect(calls).toBe(2);
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(10_000);
      expect(calls).toBe(2);
    });

    it('starts the log again on a Reset cluster, and goes on from there', () => {
      const { source, reads, stop } = follow();
      vi.advanceTimersByTime(5_000);
      source.act.power(['c001'], 'reset', 'jdoe');
      vi.advanceTimersByTime(10_000);
      const before = reads.at(-1)!.lines;
      source.director.reset();
      const again = reads.at(-1)!.lines;
      expect(again.map((l) => l.text)).toEqual(reads[0].lines.map((l) => l.text));
      const used = new Set(before.map((l) => l.id));
      expect(again.filter((l) => used.has(l.id))).toEqual([]);
      source.act.power(['c001'], 'reset', 'jdoe');
      vi.advanceTimersByTime(10_000);
      expect(reads.at(-1)!.lines.length).toBeGreaterThan(again.length);
      stop();
    });

    it('has none for a host it does not know', () => {
      const source = createSimulatorSource();
      const heard = vi.fn();
      const stop = source.tailConsole('zz9', heard);
      stop();
      expect(heard).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('powers hosts through act.power, and publishes at once', () => {
    const source = createSimulatorSource();
    const seen = vi.fn();
    const unsubscribe = source.subscribe(seen);
    const id = source.act.power(['c001'], 'off', 'jdoe');
    expect(source.getSnapshot().actions.find((a) => a.id === id)).toMatchObject({
      pack: 'operation',
      action: 'power off',
      state: 'running',
    });
    expect(seen).toHaveBeenCalled();
    vi.advanceTimersByTime(1400);
    expect(source.getSnapshot().hosts.find((h) => h.name === 'c001')?.power).toBe('off');
    unsubscribe();
  });

  it('refuses a bad power request without publishing, and publishes the refusal of a busy host', () => {
    const source = createSimulatorSource();
    const seen = vi.fn();
    const unsubscribe = source.subscribe(seen);
    expect(() => source.act.power(['zz9'], 'on', 'jdoe')).toThrow();
    expect(seen).not.toHaveBeenCalled();
    source.act.power(['c001'], 'on', 'jdoe');
    seen.mockClear();
    expect(() => source.act.power(['c001'], 'on', 'jdoe')).toThrow('Already in a running job');
    expect(seen).toHaveBeenCalled();
    unsubscribe();
  });

  it('ticks exactly 1000 ms apart in world time, however late the timers fire', () => {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    for (let i = 0; i < 5; i++) {
      late(7);
      vi.advanceTimersByTime(1000);
    }
    expect(ticks).toEqual([1, 2, 3, 4, 5].map((s) => NOW + s * 1000));
    expect(source.getSnapshot().now).toBe(NOW + 5000);

    // A timer 2 s late: the ticks it missed run at once, still on the 1 s grid.
    late(2000);
    vi.advanceTimersByTime(1000);
    expect(ticks.slice(5)).toEqual([6, 7, 8].map((s) => NOW + s * 1000));
    unsubscribe();
  });

  it('after a gap longer than a minute, runs 60 ticks then jumps to real time', () => {
    const world = createWorld(NOW);
    let ranAt = 0;
    after(world, 300_000, (w) => (ranAt = w.now));
    const source = createSimulatorSource(world);
    source.subscribe(() => {})();
    vi.setSystemTime(NOW + 600_000);

    // Timers are overdue: the pump fires at once.
    const unsubscribe = source.subscribe(() => {});
    vi.advanceTimersByTime(0);
    expect(ticks).toHaveLength(60);
    expect(ticks.at(-1)).toBe(NOW + 60_000);
    expect(ranAt).toBe(NOW + 300_000);
    expect(world.now).toBe(NOW + 600_000);
    expect(source.getSnapshot().now).toBe(NOW + 600_000);

    vi.advanceTimersByTime(1000);
    expect(ticks).toHaveLength(61);
    expect(ticks.at(-1)).toBe(NOW + 601_000);
    unsubscribe();
  });
});

describe('createSimulatorSource actions', () => {
  it('publishes at once what an action changed, and gives the id of its job', () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const before = source.getSnapshot();
    expect(before.hosts.find((h) => h.name === 'c017')?.latched).toBe(true);

    const id = source.act.ack(['c017'], 'disk replaced', 'jdoe');
    const after = source.getSnapshot();
    expect(after).not.toBe(before);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(after.hosts.find((h) => h.name === 'c017')?.latched).toBe(false);
    expect(after.actions[0]).toMatchObject({ id, action: 'acknowledge', by: 'jdoe' });
    expect(after.events.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['Acknowledge', 'AUDIT'])
    );
    unsubscribe();
  });

  it('adds a note through store.addNote, publishes, and the host detail lists it by jdoe', async () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const before = source.getSnapshot();
    const added = source.store.addNote(['c017'], '  Swapped the DIMM ', 'jdoe');
    // Published in the call, before the promise is awaited.
    expect(source.getSnapshot()).not.toBe(before);
    expect(listener).toHaveBeenCalledTimes(1);
    const id = await added;
    expect(id).toBe(`n-${FIRST}`); // after the seeds' ids
    expect(wholeDetail(source.hostDetail('c017')).store.notes).toEqual([
      { id, hosts: ['c017'], text: 'Swapped the DIMM', removed: null, by: 'jdoe', at: NOW },
    ]);
    expect(wholeDetail(source.hostDetail('c018')).store.notes).toEqual([]);
    unsubscribe();
  });

  it('an admin removes the text of a note, published before the promise resolves', async () => {
    const source = createSimulatorSource();
    source.director.setIdentity({ user: 'alice', role: 'admin' });
    const id = await source.store.addNote(['c017'], 'BMC password: hunter2', 'jdoe');
    await source.store.removeText(id, 'It held a password', 'alice');
    expect(wholeDetail(source.hostDetail('c017')).store.notes).toEqual([
      {
        id,
        hosts: ['c017'],
        text: '',
        removed: { by: 'alice', at: NOW, reason: 'It held a password' },
        by: 'jdoe',
        at: NOW,
      },
    ]);
  });

  it('refuses a removal to an operator, and publishes nothing', async () => {
    const source = createSimulatorSource();
    source.director.setIdentity({ user: 'jdoe', role: 'operator' });
    const id = await source.store.addNote(['c017'], 'BMC password: hunter2', 'jdoe');
    const before = source.getSnapshot();
    await expect(source.store.removeText(id, 'It held a password', 'jdoe')).rejects.toThrow(
      'admin level needed, jdoe is operator'
    );
    expect(source.getSnapshot()).toBe(before);
  });

  it('rejects a note with a tab and publishes nothing', async () => {
    const source = createSimulatorSource();
    const before = source.getSnapshot();
    await expect(source.store.addNote(['c017'], 'two\tcells', 'jdoe')).rejects.toThrow(/control/i);
    await expect(source.store.addNote(['nope'], 'text', 'jdoe')).rejects.toThrow('nope');
    expect(source.getSnapshot()).toBe(before);
    expect(wholeDetail(source.hostDetail('c017')).store.notes).toEqual([]);
  });

  it('refuses a note on no node, and publishes nothing', async () => {
    const source = createSimulatorSource();
    const before = source.getSnapshot();
    await expect(source.store.addNote([], 'text', 'jdoe')).rejects.toThrow('A note needs a node.');
    expect(source.getSnapshot()).toBe(before);
  });

  it('addNote on c[001-004] is one note on four host records', async () => {
    const source = createSimulatorSource();
    const id = await source.store.addNote(expand('c[001-004]'), 'Rack 1 PDU checked', 'jdoe');
    for (const name of expand('c[001-004]')) {
      expect(wholeDetail(source.hostDetail(name)).store.notes.map((n) => n.id)).toEqual([id]);
    }
    expect(wholeDetail(source.hostDetail('c005')).store.notes).toEqual([]);
    const notes = wholeDetail(source.hostDetail('c001')).store.notes;
    expect(notes[0].hosts).toEqual(['c001', 'c002', 'c003', 'c004']);
  });

  it('recordAction publishes, and board.revision goes up', async () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const before = source.getSnapshot();
    const id = await source.store.recordAction(
      { hosts: ['c017'], action: 'Drain', text: 'disk swap' },
      'jdoe'
    );
    expect(id).toMatch(/^j-\d+$/);
    const after = source.getSnapshot();
    expect(after).not.toBe(before);
    expect(after.board.revision).toBeGreaterThan(before.board.revision);
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(
      source.store.recordAction({ hosts: ['nope'], action: 'Drain', text: '' }, 'jdoe')
    ).rejects.toThrow('nope');
    expect(source.getSnapshot()).toBe(after);
    unsubscribe();
  });

  describe('the journal', () => {
    const query = (change: Partial<JournalQuery> = {}): JournalQuery => ({
      text: '',
      chip: null,
      hosts: [],
      by: null,
      plan: null,
      since: NOW - 90 * 86_400_000,
      offset: 0,
      limit: 25,
      ...change,
    });

    it('queryJournal answers the seeded history, newest first', async () => {
      const source = createSimulatorSource();
      void source.store.recordAction(
        { hosts: ['c017'], action: 'Drain', text: 'disk swap' },
        'jdoe'
      );
      const page = await source.queryJournal(query());
      expect(page.total).toBeGreaterThan(5);
      expect(page.entries[0]).toMatchObject({ action: 'Drain', text: 'disk swap', by: 'jdoe' });
      expect(page.entries[0].hosts).toEqual(['c017']);
      const times = page.entries.map((e) => e.at);
      expect(times).toEqual([...times].sort((a, b) => b - a));
      expect(page.authors).toContain('jdoe');
      const notes = await source.queryJournal(query({ chip: 'notes' }));
      expect(notes.entries.length).toBeGreaterThan(0);
      expect(notes.entries.every((e) => e.kind === 'note')).toBe(true);
    });

    it('refuses the journal to a viewer once the Director says so', async () => {
      const source = createSimulatorSource();
      const page = await source.queryJournal(query());
      expect(page.total).toBeGreaterThan(0);
      expect(page.entries).toHaveLength(Math.min(page.total, query().limit));
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      await expect(source.queryJournal(query())).rejects.toThrow(
        'operator level needed, jdoe is viewer'
      );
      // Back to a role that may read it, the same history comes back.
      source.director.setIdentity({ user: 'jdoe', role: 'admin' });
      await expect(source.queryJournal(query())).resolves.toEqual(page);
    });

    it('gives a viewer the silences without their author and their comment', () => {
      const source = createSimulatorSource();
      const before = source.getSnapshot().silences;
      expect(before).toMatchObject([{ createdBy: 'akim', comment: 'chrony rework on svc4' }]);
      source.director.setIdentity({ user: 'akim', role: 'viewer' });
      expect(source.getSnapshot().silences).toEqual(
        before.map((s) => ({ ...s, createdBy: null, comment: null }))
      );
      source.director.setIdentity({ user: 'jdoe', role: 'operator' });
      expect(source.getSnapshot().silences).toEqual(before);
    });

    it('has the texts of a silence nowhere in the snapshot of a viewer', () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const said = () => {
        const text = JSON.stringify(source.getSnapshot());
        return ['chrony rework on svc4', '"createdBy":"akim"'].filter((s) => text.includes(s));
      };
      expect(said()).toHaveLength(2);
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      expect(said()).toEqual([]);
      world.prometheusDownAt = world.now;
      source.director.setIdentity({ user: 'mlefevre', role: 'viewer' });
      expect(source.getSnapshot().reads.pending.failure).not.toBeNull();
      expect(said()).toEqual([]);
      source.director.reset();
      expect(source.getSnapshot().silences).toHaveLength(1);
      expect(said()).toEqual([]);
      source.director.setIdentity({ user: 'jdoe', role: 'operator' });
      expect(said()).toHaveLength(2);
    });

    it('queryThread refuses a viewer', async () => {
      const source = createSimulatorSource();
      await expect(source.queryThread(['c017'], 0)).resolves.toMatchObject({ more: false });
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      await expect(source.queryThread(['c017'], 0)).rejects.toThrow(
        'operator level needed, jdoe is viewer'
      );
    });

    it('queryProbeGroups gives the groups in the order written, and refuses a viewer', async () => {
      const source = createSimulatorSource();
      const groups = await source.queryProbeGroups();
      expect(groups).toHaveLength(12);
      expect(groups.map((g) => g.name).slice(0, 3)).toEqual(['fn_compute', 'fn_gpu', 'fn_storage']);
      expect(groups.at(-1)).toMatchObject({ name: 'rack_g03', kind: 'custom' });
      expect(groups.at(-1)!.hosts).toHaveLength(16);
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      await expect(source.queryProbeGroups()).rejects.toThrow('operators only');
      source.director.setIdentity({ user: 'jdoe', role: 'admin' });
      await expect(source.queryProbeGroups()).resolves.toEqual(groups);
    });

    it('queryProbeScripts gives the scripts installed, and refuses a viewer', async () => {
      const source = createSimulatorSource();
      const { test, scripts } = await source.queryProbeScripts();
      expect(test).toBe(true);
      expect(scripts.map((s) => s.name)).toEqual(
        [...PACK_SCRIPTS.map((s) => s.name), 'check_prometheus'].sort()
      );
      for (const script of PACK_SCRIPTS) expect(scripts).toContainEqual(script);
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      await expect(source.queryProbeScripts()).rejects.toThrow('operators only');
    });

    describe('testProbe', () => {
      const KERNEL = { host: 'c017', probe: 'ssh_check_dmesg_errors', args: 'crit' };
      /** The end of a promise, once it has one. */
      const endOf = (promise: Promise<unknown>) => {
        const end: { is?: unknown } = {};
        promise.then(
          (value) => (end.is = value),
          (error: unknown) => (end.is = error)
        );
        return end;
      };

      it('gives the result once the probe has run, and changes nothing the pages read', async () => {
        const source = createSimulatorSource();
        const leave = source.subscribe(() => {});
        const { events, actions, notifications, board, alerts } = source.getSnapshot();
        const { entries } = await source.queryJournal(query());
        const detail = wholeDetail(source.hostDetail('c017'));
        const test = endOf(source.testProbe(KERNEL));
        await vi.advanceTimersByTimeAsync(599);
        expect(test).toEqual({});
        await vi.advanceTimersByTimeAsync(1);
        expect(test.is).toMatchObject({ ok: false, exitCode: 2, tookMs: 600 });
        const after = source.getSnapshot();
        expect(after.events).toEqual(events);
        expect(after.actions).toEqual(actions);
        expect(after.notifications).toEqual(notifications);
        expect(after.board).toEqual(board);
        expect(after.alerts.length).toBe(alerts.length);
        expect((await source.queryJournal(query())).entries).toEqual(entries);
        expect(wholeDetail(source.hostDetail('c017')).supervision).toEqual(detail.supervision);
        leave();
      });

      it('runs with nobody listening, and stops the clock once it has ended', async () => {
        const source = createSimulatorSource();
        const test = endOf(source.testProbe(KERNEL));
        await vi.advanceTimersByTimeAsync(600);
        expect(test.is).toMatchObject({ exitCode: 2 });
        expect(vi.getTimerCount()).toBe(0);
      });

      it('refuses a viewer, an unknown host and what Supervision refuses', async () => {
        const source = createSimulatorSource();
        await expect(source.testProbe({ ...KERNEL, host: 'nope' })).rejects.toThrow('inventory');
        await expect(source.testProbe({ ...KERNEL, probe: '../x' })).rejects.toThrow('No probe');
        source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
        await expect(source.testProbe(KERNEL)).rejects.toThrow('operators only');
        expect(vi.getTimerCount()).toBe(0);
      });

      it('rejects when the cluster is made again before its end', async () => {
        const source = createSimulatorSource();
        const leave = source.subscribe(() => {});
        const test = endOf(source.testProbe(KERNEL));
        source.director.reset();
        await vi.advanceTimersByTimeAsync(0);
        expect(test.is).toMatchObject({ message: 'The cluster was made again before the end.' });
        leave();
      });

      it('rejects when its asker gives up', async () => {
        const source = createSimulatorSource();
        const left = new AbortController();
        const test = endOf(source.testProbe({ ...KERNEL, signal: left.signal }));
        left.abort();
        await vi.advanceTimersByTimeAsync(0);
        expect(test.is).toBe(left.signal.reason);
        expect(vi.getTimerCount()).toBe(0);
      });
    });

    it('publishes when the identity changes, and not when it stays', () => {
      const source = createSimulatorSource();
      const listener = vi.fn();
      const unsubscribe = source.subscribe(listener);
      source.director.setIdentity({ user: 'jdoe', role: 'operator' });
      expect(listener).not.toHaveBeenCalled();
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      expect(listener).toHaveBeenCalledTimes(1);
      // Another user with the same role is another identity too.
      source.director.setIdentity({ user: 'alice', role: 'viewer' });
      expect(listener).toHaveBeenCalledTimes(2);
      unsubscribe();
    });

    it('the identity survives Reset cluster', async () => {
      const source = createSimulatorSource();
      source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
      source.director.reset();
      await expect(source.queryJournal(query())).rejects.toThrow('operator level needed');
    });
  });

  it('each store write publishes', async () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const post = { text: ' Swapped the DIMM ', part: 'DIMM A3', serial: '  ', ticket: null };
    let before = source.getSnapshot();
    expect(await source.store.claim(['c017'], 'jdoe', true)).toEqual(['c017']);
    expect(source.getSnapshot()).not.toBe(before);
    expect(wholeDetail(source.hostDetail('c017')).store.claim).toEqual({ by: 'jdoe', since: NOW });
    before = source.getSnapshot();
    const id = await source.store.addLogbookEntry('c017', post, 'jdoe');
    expect(source.getSnapshot()).not.toBe(before);
    expect(wholeDetail(source.hostDetail('c017')).store.logbook).toEqual([
      {
        id,
        text: 'Swapped the DIMM',
        removed: null,
        part: 'DIMM A3',
        serial: null,
        ticket: null,
        by: 'jdoe',
        at: NOW,
      },
    ]);
    before = source.getSnapshot();
    void source.store.release(['c017'], 'jdoe');
    expect(source.getSnapshot()).not.toBe(before);
    expect(wholeDetail(source.hostDetail('c017')).store.claim).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });

  it('the plan scenario publishes its plan once, with its step', () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    source.director.select('plan');
    const before = source.getSnapshot().board.plans.length;
    source.director.next();
    expect(source.getSnapshot().board.plans).toHaveLength(before + 1);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('a scenario plays while the page shows a viewer', () => {
    const source = createSimulatorSource();
    const { director } = source;
    director.setIdentity({ user: 'akim', role: 'viewer' });
    director.select('gpu');
    const { steps } = director.getState().scenario!;
    steps.forEach((_, i) => {
      director.next();
      expect(director.getState()).toMatchObject({ step: i, error: null });
      // The store ends the claim on a tick, once g042 is back: none runs here.
      const claim = wholeDetail(source.hostDetail('g042')).store.claim;
      expect(claim?.by, steps[i].label).toBe(i < 4 ? undefined : 'jdoe');
    });
    expect(steps).toHaveLength(8);
    // The page as a viewer has it: who and when, and no text.
    const swapped = { by: 'jdoe', at: NOW };
    expect(wholeDetail(source.hostDetail('g042')).store.logbook).toMatchObject([
      { ...swapped, text: '', part: null, serial: null, ticket: null },
    ]);
    director.setIdentity({ user: 'jdoe', role: 'operator' });
    expect(wholeDetail(source.hostDetail('g042')).store.logbook).toMatchObject([
      { ...swapped, text: 'GPU 2 swapped', ticket: 'RMA #4471' },
    ]);
  });

  it.each(['gpu', 'rack', 'plan'] as const)(
    'a viewer reads the name of every action of the demo, the %s scenario played',
    async (id) => {
      const source = createSimulatorSource();
      const unsubscribe = source.subscribe(() => {});
      const { director } = source;
      director.select(id);
      for (const step of director.getState().scenario!.steps) {
        director.next();
        expect(director.getState().error, step.label).toBeNull();
        vi.advanceTimersByTime(5000);
      }
      const { entries, total } = await source.queryJournal({
        text: '',
        chip: null,
        hosts: [],
        by: null,
        plan: null,
        since: 0,
        offset: 0,
        limit: 500,
      });
      expect(entries).toHaveLength(total);
      const actions = entries.filter((e) => e.kind === 'action').map((e) => e.action!);
      expect(actions).toContain('Resume');
      expect(actions.filter((name) => !isOwnActionName(name))).toEqual([]);
      unsubscribe();
    },
    SLOW
  );

  it('a write of the page goes through whatever the role: its own gates decide', async () => {
    const source = createSimulatorSource();
    source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
    const note = await source.store.addNote(
      ['c001'],
      'Not sent to c001: the role was lost',
      'jdoe'
    );
    expect(note).toMatch(/^n-/);
    const id = source.act.silence(
      { hosts: ['c001'], endsAt: NOW + 3_600_000, comment: 'PDU' },
      'jdoe'
    );
    await expect(source.store.linkSilence(id, ['c001'])).resolves.toBeUndefined();
  });

  it("a release of another's claim rejects and publishes nothing", async () => {
    const source = createSimulatorSource();
    void source.store.claim(['c017'], 'mlefevre', true);
    const before = source.getSnapshot();
    await expect(source.store.release(['c017'], 'jdoe')).rejects.toThrow('mlefevre');
    await expect(source.store.release(['c018'], 'jdoe')).rejects.toThrow(/not assigned to anyone/);
    await expect(source.store.claim(['nope'], 'jdoe', true)).rejects.toThrow('nope');
    await expect(
      source.store.addLogbookEntry(
        'c017',
        { text: '', part: null, serial: null, ticket: null },
        'jdoe'
      )
    ).rejects.toThrow();
    expect(source.getSnapshot()).toBe(before);
    expect(wholeDetail(source.hostDetail('c017')).store.claim).toMatchObject({ by: 'mlefevre' });
  });

  it("empties the notes on the Director's Reset cluster", () => {
    const source = createSimulatorSource();
    void source.store.addNote(['c017'], 'Swapped the DIMM', 'jdoe');
    expect(wholeDetail(source.hostDetail('c017')).store.notes).toHaveLength(1);
    source.director.reset();
    expect(wholeDetail(source.hostDetail('c017')).store.notes).toEqual([]);
  });

  it('Reset cluster leaves no claim of the old world on the board, the host, the journal or the thread', async () => {
    const source = createSimulatorSource();
    // Who took c001 from now on, as the journal and the thread read it.
    const journal = async () =>
      (
        await source.queryJournal({
          text: '',
          chip: null,
          hosts: ['c001'],
          by: null,
          plan: null,
          since: NOW,
          offset: 0,
          limit: 50,
        })
      ).entries
        .filter((e) => e.kind === 'claim')
        .map((e) => e.by);
    const thread = async () =>
      (await source.queryThread(['c001'], NOW)).entries
        .filter((e) => e.kind === 'claim')
        .map((e) => e.by);
    expect(await source.store.claim(['c001'], 'jdoe', false)).toEqual(['c001']);
    expect(source.getSnapshot().board.claimByHost.get('c001')?.by).toBe('jdoe');
    expect(await journal()).toEqual(['jdoe']);
    expect(await thread()).toEqual(['jdoe']);
    source.director.reset();
    expect(source.getSnapshot().board.claimByHost.has('c001')).toBe(false);
    expect(wholeDetail(source.hostDetail('c001')).store.claim).toBeNull();
    expect(await journal()).toEqual([]);
    expect(await thread()).toEqual([]);
    // The write after the reset goes to the new world, where c001 is free.
    expect(await source.store.claim(['c001'], 'mlefevre', false)).toEqual(['c001']);
    expect(source.getSnapshot().board.claimByHost.get('c001')?.by).toBe('mlefevre');
    expect(wholeDetail(source.hostDetail('c001')).store.claim).toEqual({
      by: 'mlefevre',
      since: NOW,
    });
    expect(await journal()).toEqual(['mlefevre']);
    expect(await thread()).toEqual(['mlefevre']);
  });

  it('drains and resumes through the Slurm pack, one node every 160 ms', () => {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    const id = source.act.drain(['c001', 'c002'], 'disk swap', 'jdoe');
    expect(source.getSnapshot().actions[0]).toMatchObject({
      id,
      pack: 'slurm',
      action: 'drain',
      state: 'running',
      done: 0,
    });
    vi.advanceTimersByTime(160);
    const hosts = () => source.getSnapshot().hosts;
    expect(hosts().find((h) => h.name === 'c001')?.slurm).toBe('drain');
    expect(hosts().find((h) => h.name === 'c002')?.slurm).not.toBe('drain');
    vi.advanceTimersByTime(160);
    expect(source.getSnapshot().actions[0]).toMatchObject({ id, state: 'success', done: 2 });
    expect(hosts().find((h) => h.name === 'c002')?.slurm).toBe('drain');

    source.act.resume(['c001', 'c002'], 'jdoe');
    vi.advanceTimersByTime(320);
    expect(hosts().find((h) => h.name === 'c001')?.slurm).not.toBe('drain');
    unsubscribe();
  });

  it('refuses a bad Slurm request without publishing, a busy node with its AUDIT line', () => {
    const source = createSimulatorSource();
    const before = source.getSnapshot();
    expect(() => source.act.drain(['io01'], 'disk swap', 'jdoe')).toThrow(/not a Slurm node/);
    expect(() => source.act.drain(['c001'], '-f', 'jdoe')).toThrow(/"-"/);
    expect(source.getSnapshot()).toBe(before);

    source.act.drain(['c001'], 'disk swap', 'jdoe');
    const busy = source.getSnapshot();
    expect(() => source.act.resume(['c001'], 'jdoe')).toThrow(/Already in a running job/);
    expect(source.getSnapshot()).not.toBe(busy);
    expect(source.getSnapshot().events[0]).toMatchObject({
      kind: 'AUDIT',
      text: expect.stringMatching(/^resume failed: Already in a running job/) as string,
    });
  });

  it('follows a probe job as the clock runs', () => {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    const id = source.act.probe(['c001'], 'jdoe');
    expect(source.getSnapshot().actions[0]).toMatchObject({ id, state: 'running', done: 0 });
    vi.advanceTimersByTime(2600);
    expect(source.getSnapshot().actions[0]).toMatchObject({ id, state: 'success', done: 1 });
    unsubscribe();
  });

  describe('logs', () => {
    const query = (over: Partial<LogQuery> = {}): LogQuery => ({
      host: '',
      group: '',
      rack: '',
      unit: '',
      levels: [],
      contains: '',
      windowMs: 60_000,
      limit: 1000,
      ...over,
    });
    const NEVER = new AbortController().signal;
    /** What a tail calls, when only the lines matter: the simulator never fails nor leaves any out. */
    const onLines = (take: (lines: LogLine[]) => void) => ({
      onLines: (lines: LogLine[], more: boolean) => {
        expect(more).toBe(false);
        take(lines);
      },
      onError: () => expect.unreachable(),
    });
    const minutes = (n: number) => {
      const source = createSimulatorSource();
      const unsubscribe = source.subscribe(() => {});
      vi.advanceTimersByTime(n * 60_000);
      return { source, unsubscribe };
    };

    it('answers a Prometheus matrix through normalize', async () => {
      const { source, unsubscribe } = minutes(2);
      const now = source.getSnapshot().now;
      const hour = 3_600_000;
      const series = await source.queryRange({
        metric: 'clusterPowerW',
        start: now - hour,
        end: now,
        stepMs: 60_000,
      });
      expect(series.name).toBe('');
      expect(series.points).toHaveLength(60);
      expect(series.points.every((p) => p.t > now - hour && p.t <= now && p.v > 0)).toBe(true);
      const host = await source.queryRange({
        metric: 'temperature',
        host: 'c001',
        start: now - hour,
        end: now,
        stepMs: 60_000,
      });
      expect(host.name).toBe('node_hwmon_temp_celsius');
      await expect(
        source.queryRange({
          metric: 'cpu',
          host: 'nope',
          start: now - hour,
          end: now,
          stepMs: 60_000,
        })
      ).rejects.toThrow('nope');
      unsubscribe();
    });

    it('answers no point for a BMC that does not answer, at any range', async () => {
      // An unaligned clock puts the first step point before the ring.
      const source = createSimulatorSource(createWorld(Date.UTC(2026, 11, 14, 9) + 1234));
      const now = source.getSnapshot().now;
      for (const range of [15 * 60_000, 30 * 60_000]) {
        const series = await source.queryRange({
          metric: 'powerW',
          host: 'c330',
          start: now - range,
          end: now,
          stepMs: 5000,
        });
        expect(series.points).toEqual([]);
      }
    });

    it('rejects a step that is not above 0', async () => {
      const source = createSimulatorSource(createWorld(Date.UTC(2026, 11, 14, 9)));
      const now = source.getSnapshot().now;
      await expect(
        source.queryRange({ metric: 'clusterPowerW', start: now - 60_000, end: now, stepMs: 0 })
      ).rejects.toThrow(RangeError);
    });

    it('queries the last minute of lines, oldest first', async () => {
      const { source, unsubscribe } = minutes(3);
      const now = source.getSnapshot().now;
      const lines = await source.queryLogs(query(), NEVER);
      expect(lines.length).toBeGreaterThan(50);
      expect(lines.every((l) => l.ts >= now - 60_000 && l.ts <= now)).toBe(true);
      expect(lines.map((l) => l.ts)).toEqual([...lines.map((l) => l.ts)].sort((a, b) => a - b));
      const wider = await source.queryLogs(query({ windowMs: 120_000 }), NEVER);
      expect(wider.length).toBeGreaterThan(lines.length);
      unsubscribe();
    });

    it('keeps the newest lines under the limit', async () => {
      const { source, unsubscribe } = minutes(3);
      const all = await source.queryLogs(query(), NEVER);
      const five = await source.queryLogs(query({ limit: 5 }), NEVER);
      expect(five).toEqual(all.slice(-5));
      expect(await source.queryLogs(query({ limit: 0 }), NEVER)).toEqual([]);
      unsubscribe();
    });

    it('gives the oldest lines of the window on request, oldest first', async () => {
      const { source, unsubscribe } = minutes(3);
      const all = await source.queryLogs(query(), NEVER);
      expect(await source.queryLogs(query({ limit: 5, oldest: true }), NEVER)).toEqual(
        all.slice(0, 5)
      );
      unsubscribe();
    });

    it('counts the lines of each level, whatever the newest ones it gives', async () => {
      const { source, unsubscribe } = minutes(3);
      const all = await source.queryLogs(query({ limit: 5000 }), NEVER);
      const of = (level: string, some = all) => some.filter((l) => l.level === level).length;
      const asked = query();
      expect(await source.countLogs(asked, NEVER)).toEqual({
        error: of('error'),
        warning: of('warning'),
        info: of('info'),
      });
      expect(of('info')).toBeGreaterThan(50);
      const sshd = all.filter((l) => l.unit === 'sshd');
      expect((await source.countLogs({ ...asked, unit: 'sshd' }, NEVER)).info).toBe(
        of('info', sshd)
      );
      unsubscribe();
    });

    it('names the units of the lines it holds, sorted, each once', async () => {
      const { source, unsubscribe } = minutes(1);
      const all = await source.queryLogs(query({ windowMs: 3_600_000, limit: 5000 }), NEVER);
      const units = await source.queryLogUnits(NEVER);
      expect(units).toEqual([...new Set(all.map((l) => l.unit))].sort());
      expect(units).toContain('sshd');
      unsubscribe();
    });

    it(
      'filters by host, and gives what it has for a window longer than its buffer',
      async () => {
        const { source, unsubscribe } = minutes(12);
        const hosts = await source.queryLogs(
          query({ host: 'c[001-004]', windowMs: 3_600_000 }),
          NEVER
        );
        expect(hosts.length).toBeGreaterThan(0);
        expect(hosts.every((l) => ['c001', 'c002', 'c003', 'c004'].includes(l.host ?? ''))).toBe(
          true
        );
        const all = await source.queryLogs(query({ windowMs: 3_600_000, limit: 5000 }), NEVER);
        expect(all.length).toBeLessThanOrEqual(2000);
        expect(all.length).toBeGreaterThan(1000);
        unsubscribe();
      },
      SLOW
    );

    it('tails the new matching lines after each tick, each once, nothing after stop', async () => {
      const { source, unsubscribe } = minutes(1);
      const got: LogLine[][] = [];
      const stopTail = source.tailLogs(
        query(),
        onLines((lines) => got.push(lines))
      );
      expect(got).toEqual([]);

      const before = source.getSnapshot().now;
      vi.advanceTimersByTime(1000);
      expect(got).toHaveLength(1);
      expect(got[0]?.every((l) => l.ts > before)).toBe(true);
      vi.advanceTimersByTime(3000);
      const ids = got.flat().map((l) => l.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(got.every((lines) => lines.length > 0)).toBe(true);
      const ts = got.flat().map((l) => l.ts);
      expect(ts).toEqual([...ts].sort((a, b) => a - b));

      stopTail();
      const count = got.length;
      vi.advanceTimersByTime(3000);
      expect(got).toHaveLength(count);
      unsubscribe();
    });

    it(
      'tails only the lines that match the filter',
      () => {
        const { source, unsubscribe } = minutes(1);
        const got: LogLine[] = [];
        const stopTail = source.tailLogs(
          query({ levels: ['error'] }),
          onLines((lines) => got.push(...lines))
        );
        vi.advanceTimersByTime(600_000);
        expect(got.length).toBeGreaterThan(0);
        expect(got.every((l) => l.level === 'error')).toBe(true);
        stopTail();
        unsubscribe();
      },
      SLOW
    );

    it('includes the line at the start of the window, and not the one before', async () => {
      const { source, unsubscribe } = minutes(1);
      const now = source.getSnapshot().now;
      const all = await source.queryLogs(query({ windowMs: 60_000 }), NEVER);
      const first = all[0]!;
      const age = now - first.ts;
      expect((await source.queryLogs(query({ windowMs: age }), NEVER)).map((l) => l.id)).toContain(
        first.id
      );
      expect(
        (await source.queryLogs(query({ windowMs: age - 1 }), NEVER)).map((l) => l.id)
      ).not.toContain(first.id);
      unsubscribe();
    });

    it(
      'tails what a query holds after the tail started, across a scenario step',
      async () => {
        const { source, unsubscribe } = minutes(1);
        const everything = query({ windowMs: 3_600_000, limit: 5000 });
        const known = new Set((await source.queryLogs(everything, NEVER)).map((l) => l.id));
        const got: LogLine[] = [];
        const stopTail = source.tailLogs(
          query(),
          onLines((lines) => got.push(...lines))
        );
        source.director.select('gpu');
        source.director.next();
        vi.advanceTimersByTime(60_000);
        source.director.next();
        vi.advanceTimersByTime(30_000);
        const expected = (await source.queryLogs(everything, NEVER))
          .map((l) => l.id)
          .filter((id) => !known.has(id));
        expect(expected.length).toBeGreaterThan(100);
        expect(got.map((l) => l.id).sort()).toEqual(expected.sort());
        stopTail();
        unsubscribe();
      },
      SLOW
    );

    it('keeps the clock running for a tail alone, and stops it with the tail', () => {
      const source = createSimulatorSource();
      const got: LogLine[][] = [];
      const stopTail = source.tailLogs(
        query(),
        onLines((lines) => got.push(lines))
      );
      vi.advanceTimersByTime(3000);
      expect(got.length).toBeGreaterThan(0);
      stopTail();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe('the size of the cluster', () => {
  const start = () => {
    const source = createSimulatorSource();
    const stop = source.subscribe(() => {});
    const { director } = source;
    return { source, director, stop, hosts: () => source.getSnapshot().hosts.map((h) => h.name) };
  };

  it('is medium until told, and a new world of 20 hosts once small', () => {
    const { source, director, stop, hosts } = start();
    expect(director.getState().size).toBe('medium');
    director.setFollow(false);
    director.select('gpu');
    director.next();
    director.freezeOperation(true);
    director.stopPrometheus(true);
    vi.advanceTimersByTime(5000);

    director.setSize('small');
    expect(director.getState()).toEqual({
      size: 'small',
      scenario: null,
      step: -1,
      auto: false,
      follow: false,
      frozen: false,
      prometheusDown: false,
      error: null,
      refusals: 0,
    });
    expect(hosts()).toHaveLength(20);
    expect(source.getSnapshot().now).toBe(NOW + 5000);
    expect(source.getSnapshot().sources.prometheus.failure).toBeNull();
    expect(source.getSnapshot().actions.some((a) => a.by === 'supervision')).toBe(false);
    stop();
  });

  it('stays after a reset, and gives the same state until something changes', () => {
    const { director, stop, hosts } = start();
    director.setSize('small');
    director.reset();
    expect(director.getState().size).toBe('small');
    expect(hosts()).toHaveLength(20);
    expect(director.getState()).toBe(director.getState());
    stop();
  });

  it('does nothing for the size it has', () => {
    const { source, director, stop } = start();
    director.select('gpu');
    director.next();
    const heard = vi.fn();
    const unsubscribe = director.subscribe(heard);
    const state = director.getState();
    const snapshot = source.getSnapshot();
    director.setSize('medium');
    expect(heard).not.toHaveBeenCalled();
    expect(director.getState()).toBe(state);
    expect(source.getSnapshot()).toBe(snapshot);
    unsubscribe();
    stop();
  });

  it('stops autoplay, and leaves no step to go back to', () => {
    const { source, director, stop, hosts } = start();
    director.select('rack');
    director.autoplay(true);
    vi.advanceTimersByTime(2000);
    director.setSize('small');
    const { alerts } = source.getSnapshot();
    vi.advanceTimersByTime(30_000);
    expect(director.getState()).toMatchObject({ scenario: null, step: -1, auto: false });
    expect(source.getSnapshot().alerts).toHaveLength(alerts.length);
    director.previous();
    expect(director.getState().size).toBe('small');
    expect(hosts()).toHaveLength(20);
    stop();
  });

  it('plays no move of the cluster before again', () => {
    const { source, director, stop } = start();
    const down = () => source.getSnapshot().alerts.filter((a) => a.name === 'NodeDown').length;
    const before = down();
    director.select('rack');
    director.freezeOperation(true);
    director.next();
    vi.advanceTimersByTime(60_000);
    expect(down()).toBeGreaterThan(before);
    director.setSize('small');
    director.setSize('medium');
    director.select('gpu');
    director.next();
    director.next();
    // Previous plays the moves of this cluster again, from its start.
    director.previous();
    expect(director.getState()).toMatchObject({ scenario: { id: 'gpu' }, step: 0, frozen: false });
    expect(down()).toBe(before);
    stop();
  });

  it('plays the scenarios on the medium cluster alone', () => {
    const { director, stop } = start();
    director.setSize('small');
    director.select('gpu');
    expect(director.getState().scenario).toBeNull();
    director.setSize('medium');
    director.select('gpu');
    director.next();
    expect(director.getState()).toMatchObject({ scenario: { id: 'gpu' }, step: 0, error: null });
    stop();
  });

  it('leaves a viewer a viewer', () => {
    const { source, director, stop } = start();
    director.setIdentity({ user: 'jdoe', role: 'viewer' });
    const asViewer = source.getSnapshot().board;
    director.setSize('small');
    director.setSize('medium');
    expect(source.getSnapshot().board).toEqual(asViewer);
    expect(source.getSnapshot().silences.map((s) => s.comment)).toEqual([null]);
    stop();
  });

  it('follows no console of a host that is gone, and starts it again when it is back', () => {
    const { source, director, stop } = start();
    const reads: ConsoleRead[] = [];
    const unfollow = source.tailConsole('c300', (read) => reads.push(read));
    const first = reads[0].lines.map((l) => l.text);
    director.setSize('small');
    const before = reads.length;
    vi.advanceTimersByTime(5000);
    expect(reads).toHaveLength(before);
    expect(source.hostDetail('c300')).toBeNull();
    director.setSize('medium');
    expect(reads).toHaveLength(before + 1);
    expect(reads.at(-1)!.lines.map((l) => l.text)).toEqual(first);
    unfollow();
    stop();
  });

  it('starts the console of a host again when the new cluster has it too', () => {
    const { source, director, stop } = start();
    const reads: ConsoleRead[] = [];
    const unfollow = source.tailConsole('mg1', (read) => reads.push(read));
    // Within the second, the two logs have the same number: only their lines tell them apart.
    director.setSize('small');
    const fresh: ConsoleRead[] = [];
    source.tailConsole('mg1', (read) => fresh.push(read))();
    const texts = (read: ConsoleRead) => read.lines.map((l) => l.text);
    expect(texts(reads.at(-1)!)).toEqual(texts(fresh[0]));
    expect(texts(fresh[0])).not.toEqual(texts(reads[0]));
    unfollow();
    stop();
  });

  it.each([
    ['a group', { group: 'fn_compute' }, 'c[01-12]'],
    // The 20 hosts of the small cluster are in one rack.
    ['a rack', { rack: 'r01' }, 'c[01-12],g[01-04],io[1-2],login1,mg1'],
  ])('follows the new lines of %s on the hosts it now has', (_, of, now) => {
    const { source, director, stop } = start();
    const hosts = new Set<string | null>();
    const query: LogQuery = {
      host: '',
      group: '',
      rack: '',
      ...of,
      unit: '',
      levels: [],
      contains: '',
      windowMs: 60_000,
      limit: 1000,
    };
    const unfollow = source.tailLogs(query, {
      onLines: (lines) => lines.forEach((l) => hosts.add(l.host)),
      onError: () => expect.unreachable(),
    });
    director.setSize('small');
    // The lines the new cluster starts with are not new ones.
    expect([...hosts]).toEqual([]);
    vi.advanceTimersByTime(120_000);
    expect(hosts.size).toBeGreaterThan(0);
    expect([...hosts].filter((h) => !expand(now).includes(h!))).toEqual([]);
    unfollow();
    stop();
  });

  it('has no chart for a host that is gone', async () => {
    const { source, director, stop } = start();
    const chart = () =>
      source.queryRange({
        metric: 'cpu',
        host: 'c300',
        start: NOW - HOUR,
        end: NOW,
        stepMs: 60_000,
      });
    await expect(chart()).resolves.toBeDefined();
    director.setSize('small');
    await expect(chart()).rejects.toThrow('c300');
    stop();
  });
});

describe('the board', () => {
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const board = (source: ReturnType<typeof createSimulatorSource>) => source.getSnapshot().board;

  it('the board is the same object while the revision and the day hold', () => {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    source.setTimeZone('UTC');
    const first = board(source);
    const snapshot = source.getSnapshot();
    vi.advanceTimersByTime(30_000);
    expect(source.getSnapshot()).not.toBe(snapshot);
    expect(board(source)).toBe(first);
    // Another zone with the same midnight keeps it; another day is a new board.
    source.setTimeZone('Europe/London');
    expect(board(source)).toBe(first);
    source.setTimeZone('Asia/Tokyo');
    const tokyo = board(source);
    expect(tokyo).not.toBe(first);
    // A write moves the revision.
    void source.store.addNote(['c001'], 'PDU checked', 'alice');
    expect(board(source)).not.toBe(tokyo);
    expect(board(source).revision).toBe(tokyo.revision + 1);
    // With no write, the windows still slide, a minute at a time.
    const written = board(source);
    vi.advanceTimersByTime(29_000);
    expect(board(source)).toBe(written);
    vi.advanceTimersByTime(1000);
    expect(board(source)).not.toBe(written);
    unsubscribe();
  });

  it("a viewer's board has no text and no title", () => {
    const source = createSimulatorSource();
    source.setTimeZone('UTC');
    void source.store.reportFirstSeen(NOW, ['c018|slurm:drain:bad fan']);
    expect(board(source).firstSeen).toEqual(new Map([['c018|slurm:drain:bad fan', NOW]]));
    expect(board(source).lastUpdates.get('io11')?.text).toBe('Purging old scratch, 4 TB to go');

    source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
    const seen = board(source);
    // Who, when, node and kind stay.
    expect(seen.lastUpdates.get('io11')).toMatchObject({ kind: 'note', by: 'jdoe', text: null });
    expect([...seen.lastUpdates.values()].every((e) => e.text === null)).toBe(true);
    expect(seen.back).toHaveLength(3);
    expect(seen.back.every((e) => e.text === null && e.title === null)).toBe(true);
    expect(seen.claimByHost.get('c017')?.by).toBe('mlefevre');
    // The keys carry Slurm reasons.
    expect(seen.firstSeen.size).toBe(0);
    expect(seen.me.user).toBe('jdoe');

    // A viewer's report changes nothing and publishes nothing: phase 2's store answers it 403.
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    void source.store.reportFirstSeen(NOW, ['c019|check:ssh']);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
    source.director.setIdentity({ user: 'jdoe', role: 'operator' });
    expect([...board(source).firstSeen.keys()]).toEqual(['c018|slurm:drain:bad fan']);
  });

  it('claim and release on a list publish', async () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const before = source.getSnapshot();
    // mlefevre's c017 stays hers without a take-over.
    expect(await source.store.claim(['c017', 'c018', 'c019'], 'jdoe', false)).toEqual([
      'c018',
      'c019',
    ]);
    expect(source.getSnapshot()).not.toBe(before);
    expect(listener).toHaveBeenCalledTimes(1);
    const { claimByHost } = board(source);
    expect(claimByHost.get('c018')).toMatchObject({
      hosts: ['c018', 'c019'],
      by: 'jdoe',
      since: NOW,
    });
    expect(claimByHost.get('c019')).toBe(claimByHost.get('c018'));
    expect(claimByHost.get('c017')?.by).toBe('mlefevre');

    // Nothing left to take: nothing written, nothing published.
    const taken = source.getSnapshot();
    expect(await source.store.claim(['c018'], 'jdoe', false)).toEqual([]);
    expect(source.getSnapshot()).toBe(taken);

    expect(await source.store.claim(['c017'], 'jdoe', true)).toEqual(['c017']);
    expect(board(source).claimByHost.get('c017')?.by).toBe('jdoe');
    void source.store.release(['c017', 'c018', 'c019'], 'jdoe');
    expect(listener).toHaveBeenCalledTimes(3);
    expect(['c017', 'c018', 'c019'].some((h) => board(source).claimByHost.has(h))).toBe(false);
    unsubscribe();
  });

  it('back holds c088 and c122 today, titled "Fan replaced" and "DIMM A1 swapped"', async () => {
    const source = createSimulatorSource();
    source.setTimeZone('UTC');
    const back = () => board(source).back.map((e) => [e.hosts.join(), e.action, e.by, e.title]);
    // Since jdoe's visit, 16 h ago, earlier than midnight; newest first.
    expect(back()).toEqual([
      ['c088', 'Resume', 'alice', 'Fan replaced'],
      ['c122', 'Resume', 'mlefevre', 'DIMM A1 swapped'],
      ['c122', 'End maintenance', 'mlefevre', 'DIMM A1 swapped'],
    ]);
    expect(board(source).back[0]).toMatchObject({ at: NOW - 40 * MIN, outSince: NOW - 232 * MIN });
    // Read now: since midnight.
    expect(await source.store.markRead('jdoe')).toBe(NOW);
    expect(board(source).me).toEqual({ user: 'jdoe', lastVisit: NOW });
    expect(back()).toHaveLength(3);
    // In Chicago (UTC-6), today started at 06:00 UTC: c122 came back yesterday there.
    source.setTimeZone('America/Chicago');
    expect(back()).toEqual([['c088', 'Resume', 'alice', 'Fan replaced']]);
  });

  it('back with no last visit covers the last 24 hours, before midnight too', () => {
    const world = createWorld(NOW);
    const resume = (name: string, ago: number) =>
      recordAction(
        world,
        { hosts: [name], action: 'Resume', text: '', outSince: null },
        'mlefevre',
        NOW - ago
      );
    // 20 h ago is yesterday in UTC but within the last 24 hours; 25 h ago is not.
    resume('c050', 20 * HOUR);
    resume('c051', 25 * HOUR);
    const source = createSimulatorSource(world);
    source.setTimeZone('UTC');
    const hosts = () => board(source).back.map((e) => e.hosts.join());
    // jdoe's visit, 16 h ago, comes after the return of c050.
    expect(hosts()).toEqual(['c088', 'c122', 'c122']);
    // alice has no visit: the last 24 hours, which start before midnight.
    source.director.setIdentity({ user: 'alice', role: 'operator' });
    expect(board(source).me.lastVisit).toBeNull();
    expect(hosts()).toEqual(['c088', 'c122', 'c122', 'c050']);
  });

  it('since_last_visit counts only what others wrote since the visit', () => {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    const count = () => board(source).sinceLastVisit;
    // jdoe's visit was 16 h ago: mlefevre's note on g013 since; io11's is jdoe's own.
    expect(count()).toEqual({ notes: 1, maintenances: 0 });
    const record = (action: string, user: string) =>
      void source.store.recordAction({ hosts: ['c001'], action, text: '' }, user);
    void source.store.addNote(['c001'], 'PDU checked', 'alice');
    void source.store.addNote(['c001'], 'my own', 'jdoe');
    record('Start maintenance', 'alice');
    record('Take out of production', 'mlefevre');
    record('Start maintenance', 'jdoe');
    // A return is not a maintenance started.
    record('End maintenance', 'alice');
    expect(count()).toEqual({ notes: 2, maintenances: 2 });

    void source.store.markRead('jdoe');
    expect(count()).toEqual({ notes: 0, maintenances: 0 });
    vi.advanceTimersByTime(1000);
    void source.store.addNote(['c002'], 'after the visit', 'alice');
    expect(count()).toEqual({ notes: 1, maintenances: 0 });

    // alice has no visit: the last 24 hours, mlefevre's note on c098 of 20 h ago included, and
    // none of her own.
    source.director.setIdentity({ user: 'alice', role: 'operator' });
    expect(board(source).me).toEqual({ user: 'alice', lastVisit: null });
    expect(count()).toEqual({ notes: 4, maintenances: 2 });
    unsubscribe();
  });
});

describe('plans through the source', () => {
  const HOUR = 3_600_000;
  const input = (change: Partial<PlanInput> = {}): PlanInput => ({
    kind: 'maintenance',
    hosts: ['c001', 'c002'],
    reason: 'PDU swap',
    drainAt: NOW + HOUR,
    startsAt: NOW + 2 * HOUR,
    endsAt: NOW + 3 * HOUR,
    assignee: 'jdoe',
    ...change,
  });
  // A plan starts at least 5 minutes ahead.
  const SOON = 5 * 60_000;
  // Runs the world to `at`, in steps of 10 s: the timers due, then one tick of every step.
  const to = (w: World, at: number, step = 10_000) => {
    for (let t = w.now + step; t <= at; t += step) tick(w, t, STEPS);
  };
  const plans = (source: ReturnType<typeof createSimulatorSource>) =>
    source.getSnapshot().board.plans;

  it('plan and cancelPlan publish, and the board lists the new plan', async () => {
    const source = createSimulatorSource();
    source.setTimeZone('UTC');
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const seeded = plans(source).length;
    const id = await source.store.plan(input(), 'alice');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(plans(source)).toHaveLength(seeded + 1);
    expect(plans(source).find((p) => p.id === id)).toMatchObject({
      state: 'scheduled',
      hosts: ['c001', 'c002'],
      reason: 'PDU swap',
      by: 'alice',
      startsAt: NOW + 2 * HOUR,
    });

    void source.store.cancelPlan(id, 'Postponed', 'alice');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(plans(source).find((p) => p.id === id)?.state).toBe('cancelled');

    unsubscribe();
  });

  it('endPlan publishes, and the board shows when the plan ended', () => {
    const w = createWorld(NOW);
    const plan = createPlan(
      w,
      input({ hosts: ['c003'], drainAt: NOW, startsAt: NOW + SOON, endsAt: NOW + HOUR }),
      'alice'
    );
    to(w, NOW + SOON + 10_000);
    expect(plan.state).toBe('running');
    const source = createSimulatorSource(w);
    source.setTimeZone('UTC');
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    expect(plans(source).find((p) => p.id === plan.id)).toMatchObject({
      state: 'running',
      endsAt: NOW + HOUR,
    });
    void source.store.endPlan(plan.id, 'Done early', 'alice');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(plans(source).find((p) => p.id === plan.id)?.endsAt).toBe(w.now);
    unsubscribe();
  });

  it('an overlap is refused and publishes nothing', async () => {
    const source = createSimulatorSource();
    const id = await source.store.plan(input(), 'alice');
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const before = source.getSnapshot();
    await expect(source.store.plan(input({ hosts: ['c002', 'c009'] }), 'bob')).rejects.toThrow(
      /c002 is in "PDU swap"/
    );
    await expect(source.store.plan(input({ reason: '' }), 'bob')).rejects.toThrow();
    await expect(source.store.plan(input({ hosts: ['nope'] }), 'bob')).rejects.toThrow('nope');
    await expect(source.store.cancelPlan('p-0', 'why', 'bob')).rejects.toThrow('p-0');
    await expect(source.store.endPlan(id, 'why', 'bob')).rejects.toThrow(/only a running plan/);
    expect(source.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('queryJournal filters by plan', async () => {
    const source = createSimulatorSource();
    source.setTimeZone('UTC');
    const query = (plan: string | null): JournalQuery => ({
      text: '',
      chip: null,
      hosts: [],
      by: null,
      plan,
      since: NOW - 90 * 86_400_000,
      offset: 0,
      limit: 25,
    });
    const [first, second] = plans(source);
    const page = await source.queryJournal(query(first.id));
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({ kind: 'plan', action: 'created', by: first.by });
    expect(page.total).toBe(1);
    const other = await source.queryJournal(query(second.id));
    expect(other.total).toBe(1);
    expect(other.entries[0].id).not.toBe(page.entries[0].id);
    // No filter: both plans' entries, and the others.
    const all = await source.queryJournal(query(null));
    expect(all.total).toBeGreaterThan(3);
    expect(all.entries.map((e) => e.id)).toEqual(
      expect.arrayContaining([page.entries[0].id, other.entries[0].id])
    );
    expect(all.entries.filter((e) => e.kind !== 'plan').length).toBeGreaterThan(0);
    const none = await source.queryJournal(query('p-0'));
    expect(none.total).toBe(0);
    // A new plan's cancel is in its thread, with the reason typed.
    const id = await source.store.plan(input(), 'alice');
    void source.store.cancelPlan(id, 'Postponed', 'alice');
    const thread = await source.queryJournal(query(id));
    expect(thread.entries.map((e) => [e.action, e.by, e.text])).toEqual([
      ['cancelled', 'alice', 'Postponed'],
      ['created', 'alice', 'PDU swap'],
    ]);
  });

  it("a viewer's board has no plan reason", () => {
    const source = createSimulatorSource();
    source.setTimeZone('UTC');
    expect(plans(source).every((p) => typeof p.reason === 'string')).toBe(true);
    source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
    const seen = plans(source);
    expect(seen).toHaveLength(3);
    expect(seen.every((p) => p.reason === null)).toBe(true);
    // Who, when, nodes and state stay.
    expect(seen[0]).toMatchObject({ by: 'mlefevre', state: 'scheduled' });
    expect(seen[0].hosts).toHaveLength(32);
  });

  it('keeps a plan on the board for 7 days after it ended or was cancelled', () => {
    const DAY = 24 * HOUR;
    const w = createWorld(NOW);
    const who = { user: 'jdoe', role: 'operator' } as const;
    const onBoard = () => boardOf(w, who, NOW).plans.map((p) => p.id);
    // Cancelled now, though it was due 20 days ahead; one ended at 10:00; one held.
    const far = createPlan(
      w,
      input({
        hosts: ['c010'],
        drainAt: NOW + 20 * DAY,
        startsAt: NOW + 20 * DAY,
        endsAt: NOW + 20 * DAY + HOUR,
      }),
      'alice'
    );
    cancelPlan(w, far.id, 'Postponed', 'alice');
    expect(far.endsAt).toBe(NOW + 20 * DAY + HOUR);
    const done = createPlan(
      w,
      input({ hosts: ['c011'], drainAt: NOW, startsAt: NOW + SOON, endsAt: NOW + 2 * SOON }),
      'alice'
    );
    to(w, NOW + HOUR, 60_000);
    expect(done.state).toBe('ended');
    expect(onBoard()).toContain(done.id);
    expect(onBoard()).toContain(far.id);
    // Run the clock on by an hour at a time.
    to(w, NOW + 6 * DAY, HOUR);
    expect(onBoard()).toContain(far.id);
    expect(onBoard()).toContain(done.id);
    // Exactly 7 days after the cancel, it is still there; a second later it is gone.
    to(w, NOW + 7 * DAY, HOUR);
    expect(w.now).toBe(NOW + 7 * DAY);
    expect(onBoard()).toContain(far.id);
    tick(w, w.now + 1000, STEPS);
    expect(onBoard()).not.toContain(far.id);
    // The ended plan stays until 7 days after its end, to the second.
    expect(done.endsAt).toBe(NOW + 2 * SOON);
    tick(w, done.endsAt + 7 * DAY, STEPS);
    expect(onBoard()).toContain(done.id);
    tick(w, w.now + 1000, STEPS);
    expect(onBoard()).not.toContain(done.id);
  }, 60_000);

  it('a plan change publishes a board with the new times', () => {
    const w = createWorld(NOW);
    const source = createSimulatorSource(w);
    source.setTimeZone('UTC');
    const unsubscribe = source.subscribe(() => {});
    const seeded = plans(source)[0];
    const board = source.getSnapshot().board;
    startPlanNow(w, seeded.id);
    vi.advanceTimersByTime(1000);
    const moved = plans(source).find((p) => p.id === seeded.id)!;
    expect(source.getSnapshot().board).not.toBe(board);
    expect(moved.startsAt).toBe(NOW);
    expect(moved.startsAt).not.toBe(seeded.startsAt);
    unsubscribe();
  });

  it("a plan's ending is in the board's back, with its out_since", () => {
    const w = createWorld(NOW);
    const plan = createPlan(
      w,
      input({ hosts: ['c040'], drainAt: NOW, startsAt: NOW + SOON, endsAt: NOW + SOON + 120_000 }),
      'alice'
    );
    to(w, NOW + 900_000);
    expect(plan.state).toBe('ended');
    const source = createSimulatorSource(w);
    source.setTimeZone('UTC');
    const back = source.getSnapshot().board.back.filter((e) => e.kind === 'plan');
    expect(back.map((e) => [e.action, e.hosts, e.by])).toEqual(
      expect.arrayContaining([['End maintenance', ['c040'], 'bbui']])
    );
    const ending = back.find((e) => e.action === 'End maintenance')!;
    // The nodes left production when the plan drained them.
    expect(ending.outSince).toBe(NOW);
  });
});

it('has new data for the charts every 5 s, the interval of its samples', () => {
  const source = createSimulatorSource(createWorld(NOW));
  for (const metric of ['cpu', 'powerW', 'clusterPowerW', 'gpuTemperature'] as const) {
    expect(source.refreshMs(metric)).toBe(5000);
  }
});

describe('the GPU answers of the source', () => {
  it('answers the GPUs of g042 and none for c017', async () => {
    const source = createSimulatorSource();
    const q = { start: NOW - 30 * 60_000, end: NOW };
    expect(await source.queryGpus({ host: 'g042', ...q })).toHaveLength(4);
    expect(await source.queryGpus({ host: 'c017', ...q })).toHaveLength(0);
  });

  it('rejects the GPUs of an unknown host', async () => {
    const source = createSimulatorSource();
    await expect(
      source.queryGpuRange({
        metric: 'gpuTemperature',
        host: 'nope',
        start: NOW - 60_000,
        end: NOW,
        stepMs: 5000,
      })
    ).rejects.toThrow('nope is not in the inventory');
    await expect(source.queryGpus({ host: 'nope', start: NOW - 60_000, end: NOW })).rejects.toThrow(
      'nope is not in the inventory'
    );
  });

  it('lists the inventory GPUs of g042 and none for c017', () => {
    const source = createSimulatorSource();
    expect(wholeDetail(source.hostDetail('g042')).inventory.gpus).toHaveLength(4);
    expect(wholeDetail(source.hostDetail('c017')).inventory.gpus).toEqual([]);
  });
});

describe('the trial of a query', () => {
  const GPU = 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS';
  const hostsOf = (source: DataSource, group: string) =>
    source
      .getSnapshot()
      .hosts.filter((h) => h.group === group)
      .map((h) => h.name);

  it('finds most of the compute nodes above a load of 60, at one time of the seeded world', async () => {
    const source = createSimulatorSource();
    const hosts = hostsOf(source, 'fn_compute');
    const now = await source.queryTrial({ query: 'node_load1', hosts, end: NOW });
    expect(now.label).toBe('host');
    expect([...now.values.values()].filter((v) => v > 60)).toHaveLength(317);
  });

  it('refuses several values for a host, and what the demo cannot read', async () => {
    const source = createSimulatorSource();
    const hosts = hostsOf(source, 'fn_gpu');
    const trial = (query: string) => source.queryTrial({ query, hosts, end: NOW });
    await expect(trial(GPU)).rejects.toMatchObject({
      name: 'TrialRefused',
      message: 'Several values for g001. Keep one for each host, with max by (host) (…).',
    });
    await expect(trial('rate(x[5m])')).rejects.toMatchObject({
      name: 'ReadError',
      kind: 'rejected',
      message: 'The demo reads a single series, or max by (host) of it.',
    });
    expect((await trial(`max by (host) (${GPU})`)).values.size).toBe(64);
  });

  it('gives 7 days of a point every 30 minutes, and lets the page go on meanwhile', async () => {
    const source = createSimulatorSource();
    const hosts = hostsOf(source, 'fn_compute');
    const question = {
      query: 'node_load1',
      side: 'above' as const,
      threshold: 60,
      hosts,
      label: 'host',
      end: NOW,
    };
    const between = vi.fn();
    const asked = source.queryTrialPast(question);
    setTimeout(between);
    let done = false;
    void asked.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(between).toHaveBeenCalled();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    const { points, failed } = await asked;
    expect(points).toHaveLength(336);
    expect(points.at(-1)![0]).toBe(NOW);
    expect(points.at(0)![0]).toBe(NOW - 7 * 24 * 3600_000 + 30 * 60_000);
    expect(failed.size).toBeGreaterThan(300);
    expect(Math.max(...failed.values())).toBeLessThanOrEqual(336);

    const left = new AbortController();
    const given = expect(
      source.queryTrialPast({ ...question, signal: left.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    left.abort();
    await vi.advanceTimersByTimeAsync(1000);
    await given;
  });

  it('changes nothing of what the world does next', async () => {
    const [tried, left] = [createSimulatorSource(), createSimulatorSource()];
    const hosts = hostsOf(tried, 'fn_gpu');
    const query = `max by (host) (${GPU})`;
    await tried.queryTrial({ query, hosts, end: NOW });
    const past = tried.queryTrialPast({
      query,
      side: 'above',
      threshold: 60,
      hosts,
      label: 'host',
      end: NOW,
    });
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
    expect((await past).points).toHaveLength(336);
    // The world draws from one sequence, and its samples come from what it holds: a write of either
    // question shows in the minutes that follow.
    const stops = [tried, left].map((source) => source.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(tried.getSnapshot().now).toBe(NOW + 5 * 60_000);
    expect(tried.getSnapshot()).toEqual(left.getSnapshot());
    const temperatures = (source: DataSource) =>
      source.queryTrial({ query, hosts, end: source.getSnapshot().now });
    expect(await temperatures(tried)).toEqual(await temperatures(left));
    for (const stop of stops) stop();
  });
});

describe('a Prometheus that is stopped', () => {
  const SILENT = 'Prometheus does not answer';
  const FAILURE = {
    kind: 'down',
    message: SILENT,
    since: NOW + 5000,
    count: 2,
    refusedLogin: false,
  };
  function stopped() {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    vi.advanceTimersByTime(5000);
    source.director.stopPrometheus(true);
    return { source, unsubscribe };
  }

  it('refuses every question, until it is started again', async () => {
    const { source, unsubscribe } = stopped();
    const range = { start: NOW - 60_000, end: NOW, stepMs: 5000 };
    const questions = () => [
      source.queryRange({ metric: 'cpu', host: 'g001', ...range }),
      source.queryGpuRange({ metric: 'gpuTemperature', host: 'g001', ...range }),
      source.queryGpus({ host: 'g001', start: NOW - 60_000, end: NOW }),
      source.queryCovered({ host: 'g001', lines: [], rangeMs: 60_000, end: NOW }),
      source.queryAlertsDay({ end: NOW }),
      source.queryServicesDay({ jobs: ['alertmanager'], end: NOW }),
      source.queryTrial({ query: 'node_load1', hosts: ['g001'], end: NOW }),
      source.queryTrialPast({
        query: 'node_load1',
        side: 'above',
        threshold: 60,
        hosts: ['g001'],
        label: 'host',
        end: NOW,
      }),
    ];
    for (const question of questions()) {
      await expect(question).rejects.toMatchObject({
        name: 'ReadError',
        kind: 'down',
        message: SILENT,
      });
    }
    source.director.stopPrometheus(false);
    expect((await Promise.allSettled(questions())).map((q) => q.status)).toEqual(
      Array(8).fill('fulfilled')
    );
    unsubscribe();
  });

  it('keeps the last answer of the rules, with that failure', () => {
    const { source, unsubscribe } = stopped();
    const kept = source.rules.get();
    expect(kept).toMatchObject({ at: NOW, failure: FAILURE });
    expect(kept.data!.length).toBeGreaterThan(0);
    vi.advanceTimersByTime(2 * 60_000);
    source.rules.refresh();
    expect(source.rules.get()).toBe(kept);
    source.director.stopPrometheus(false);
    expect(source.rules.get()).toMatchObject({ at: Date.now(), failure: null });
    unsubscribe();
  });

  it('reads the rules again as soon as it is started, before their next read is due', () => {
    const { source, unsubscribe } = stopped();
    expect(source.rules.get().failure).not.toBeNull();
    vi.advanceTimersByTime(1000);
    source.director.stopPrometheus(false);
    expect(source.rules.get()).toMatchObject({ at: NOW + 6000, failure: null });
    unsubscribe();
  });

  it('never says that the rules were read after the stop, once the Director goes back', () => {
    const { source, unsubscribe } = stopped();
    const { director } = source;
    vi.advanceTimersByTime(10_000);
    director.select('gpu');
    director.next();
    vi.advanceTimersByTime(60_000);
    // Read just now, and the step back stops Prometheus again, before that.
    director.stopPrometheus(false);
    expect(source.rules.get().at).toBe(Date.now());
    director.next();
    director.previous();
    expect(director.getState().prometheusDown).toBe(true);
    const { at, failure } = source.rules.get();
    expect(failure!.since).toBeLessThan(Date.now());
    expect(at).toBe(failure!.since);
    unsubscribe();
  });

  it('is silent since the last stop, in the world of now', () => {
    const { source, unsubscribe } = stopped();
    const { director } = source;
    const since = () => source.getSnapshot().sources.prometheus.failure?.since;
    expect(since()).toBe(NOW + 5000);
    director.stopPrometheus(false);
    vi.advanceTimersByTime(1000);
    director.stopPrometheus(true);
    expect(since()).toBe(NOW + 6000);
    director.select('gpu');
    vi.advanceTimersByTime(60_000);
    director.next();
    vi.advanceTimersByTime(10 * 60_000);
    director.next();
    director.previous();
    // These ten minutes are not played again: the stop is that much later.
    expect(since()).toBeGreaterThan(NOW + 60_000);
    director.reset();
    expect(since()).toBeUndefined();
    director.stopPrometheus(true);
    expect(since()).toBe(Date.now());
    unsubscribe();
  });

  describe('in the bell', () => {
    const lines = (source: ReturnType<typeof createSimulatorSource>) =>
      source
        .getSnapshot()
        .notifications.filter((n) => n.kind === 'service')
        .map((n) => [n.title, n.body]);
    const DOWN = [
      'Prometheus does not answer',
      'No charts, no CPU and GPU numbers, and no new alert can fire.',
    ];

    it('has a line at once, and one when it is started again', () => {
      const { source, unsubscribe } = stopped();
      expect(lines(source)).toEqual([DOWN]);
      vi.advanceTimersByTime(12 * 60_000);
      expect(lines(source)).toEqual([DOWN]);
      source.director.stopPrometheus(false);
      expect(lines(source)).toEqual([
        ['Prometheus answers again', 'After 12 minutes without an answer.'],
        DOWN,
      ]);
      unsubscribe();
    });

    it('counts the whole stop when the page ran nothing for a while, as the banner does', () => {
      const { source, unsubscribe } = stopped();
      // One tick catches up with the twelve minutes.
      vi.setSystemTime(Date.now() + 12 * 60_000);
      vi.advanceTimersByTime(1000);
      source.director.stopPrometheus(false);
      expect(lines(source)[0]).toEqual([
        'Prometheus answers again',
        'After 12 minutes without an answer.',
      ]);
      unsubscribe();
    });

    it('has them too when nobody reads the snapshots in between', () => {
      const source = createSimulatorSource(createWorld(NOW));
      source.getSnapshot();
      source.director.stopPrometheus(true);
      source.director.stopPrometheus(false);
      expect(lines(source).map(([title]) => title)).toEqual(['Prometheus answers again', DOWN[0]]);
    });

    it('has one line for the stop that a step back plays again, and none after a reset', () => {
      const { source, unsubscribe } = stopped();
      const { director } = source;
      director.select('gpu');
      director.next();
      vi.advanceTimersByTime(20_000);
      director.next();
      director.previous();
      expect(director.getState().prometheusDown).toBe(true);
      expect(lines(source)).toEqual([DOWN]);
      director.reset();
      vi.advanceTimersByTime(5000);
      expect(lines(source)).toEqual([]);
      unsubscribe();
    });
  });

  it('says so of the source, and leaves the alerts and Alertmanager as they are', () => {
    const { source, unsubscribe } = stopped();
    const other = createSimulatorSource(createWorld(NOW));
    const go = other.subscribe(() => {});
    vi.setSystemTime(NOW + 5000);
    vi.advanceTimersByTime(60_000);
    const { sources, reads, alerts } = source.getSnapshot();
    expect(sources.prometheus).toMatchObject({ asOf: NOW + 5000, failure: FAILURE });
    expect(reads.pending).toEqual({ asOf: NOW + 5000, failure: FAILURE });
    expect(sources.alertmanager.failure).toBeNull();
    const ids = (list: typeof alerts) => list.map((a) => [a.name, a.state, a.host]);
    expect(ids(alerts)).toEqual(ids(other.getSnapshot().alerts));
    source.director.reset();
    expect(source.director.getState().prometheusDown).toBe(false);
    expect(source.getSnapshot().sources.prometheus.failure).toBeNull();
    go();
    unsubscribe();
  });
});

describe('the pending alerts while Prometheus is stopped', () => {
  // One pending alert that fires a minute from now, on a node with nothing else.
  function withPending() {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    const pend = (name: string, fireAt: number) =>
      world.alerts.push({
        name,
        host: 'c001',
        severity: 'warning',
        summary: name,
        since: world.now,
        state: 'pending',
        fireAt,
        derived: false,
      });
    const shown = (name: string) =>
      source
        .getSnapshot()
        .alerts.filter((a) => a.name === name && a.host === 'c001')
        .map((a) => a.state);
    return { world, source, unsubscribe, pend, shown };
  }

  it('are those of its last answer', () => {
    const { source, unsubscribe, pend, shown } = withPending();
    pend('NodeHighLoad', NOW + HOUR);
    source.director.stopPrometheus(true);
    pend('HostSwapUsageHigh', NOW + HOUR);
    vi.advanceTimersByTime(5000);
    expect([shown('NodeHighLoad'), shown('HostSwapUsageHigh')]).toEqual([['pending'], []]);
    expect(source.getSnapshot().ruleAlerts.some((a) => a.name === 'HostSwapUsageHigh')).toBe(false);
    source.director.stopPrometheus(false);
    expect([shown('NodeHighLoad'), shown('HostSwapUsageHigh')]).toEqual([['pending'], ['pending']]);
    unsubscribe();
  });

  it('are those of its last answer when nobody reads until later', () => {
    const { world, source, unsubscribe, pend, shown } = withPending();
    pend('NodeHighLoad', NOW + HOUR);
    pend('NodeClockSkew', NOW + 5000);
    source.director.stopPrometheus(true);
    pend('HostSwapUsageHigh', NOW + HOUR);
    vi.advanceTimersByTime(10_000);
    world.alerts = world.alerts.filter((a) => a.name !== 'NodeClockSkew');
    vi.advanceTimersByTime(2000);
    expect(shown('NodeHighLoad')).toEqual(['pending']);
    expect(shown('HostSwapUsageHigh')).toEqual([]);
    // It fired and resolved with nobody reading.
    expect(shown('NodeClockSkew')).toEqual([]);
    unsubscribe();
  });

  it('are listed once when they fire, and do not come back once resolved', () => {
    const { world, source, unsubscribe, pend, shown } = withPending();
    pend('NodeClockSkew', NOW + 5000);
    source.director.stopPrometheus(true);
    const count = () =>
      source.getSnapshot().alerts.filter(({ state }) => state === 'pending').length;
    const before = count();
    expect(shown('NodeClockSkew')).toEqual(['pending']);
    vi.advanceTimersByTime(10_000);
    expect(shown('NodeClockSkew')).toEqual(['firing']);
    expect(count()).toBe(before - 1);
    world.alerts = world.alerts.filter((a) => a.name !== 'NodeClockSkew');
    vi.advanceTimersByTime(2000);
    expect(shown('NodeClockSkew')).toEqual([]);
    unsubscribe();
  });
});

describe('the hosts of the simulated alerts', () => {
  it.each(['gpu', 'rack', 'plan'] as const)(
    'are those of their host label all along the %s scenario',
    (id) => {
      const source = createSimulatorSource();
      const unsubscribe = source.subscribe(() => {});
      const { director } = source;
      director.select(id);
      const seen = { hosted: 0, hostless: 0 };
      const check = () => {
        const { alerts } = source.getSnapshot();
        for (const { host, labels } of alerts) {
          expect(host).toBe(labels.host ?? null);
          seen[host === null ? 'hostless' : 'hosted']++;
        }
      };
      check();
      for (const step of director.getState().scenario!.steps) {
        director.next();
        expect(director.getState().scenario!.steps[director.getState().step]).toBe(step);
        for (let s = 0; s < 20; s++) {
          vi.advanceTimersByTime(1000);
          check();
        }
      }
      expect(seen.hosted).toBeGreaterThan(0);
      expect(seen.hostless).toBeGreaterThan(0);
      unsubscribe();
    },
    SLOW
  );
});

describe('the day of alerts', () => {
  it('is that of the world, through the answer of Prometheus', async () => {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const hours = await source.queryAlertsDay({ end: NOW });
    expect(hours).toEqual(alertsDay(world, NOW));
    expect(hours.some(({ counts }) => counts!.critical > 0)).toBe(true);
    // An hour without an alert is at zero, and no hole.
    world.alerts = [];
    world.endedAlerts = [];
    expect(await source.queryAlertsDay({ end: NOW })).toEqual(alertsDay(world, NOW));
  });
});

describe('the last 24 hours of the services', () => {
  const HALF_HOUR = 30 * 60_000;
  const JOBS = ['bluebanquise_supervision', 'alertmanager', 'prometheus_master'];

  it('has the three jobs of the site, up all along, and no other', async () => {
    const source = createSimulatorSource();
    const { end, up } = await source.queryServicesDay({ jobs: [...JOBS, 'loki'], end: NOW });
    expect(end).toBe(NOW);
    expect([...up.keys()]).toEqual(JOBS);
    for (const marks of up.values()) expect(marks).toEqual(Array(48).fill(true));
    const one = await source.queryServicesDay({ jobs: ['alertmanager'], end: NOW });
    expect([...one.up.keys()]).toEqual(['alertmanager']);
  });

  it('has no sample of the half hours in which Prometheus was stopped all along', async () => {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const play = (ms: number) => advance(world, world.now + ms);
    // One stop of 2 h, then one of 5 min, that leaves samples on both sides.
    source.director.stopPrometheus(true);
    play(4 * HALF_HOUR);
    source.director.stopPrometheus(false);
    play(4 * HALF_HOUR);
    source.director.stopPrometheus(true);
    play(5 * 60_000);
    source.director.stopPrometheus(false);
    play(HALF_HOUR - 5 * 60_000);
    const { up } = await source.queryServicesDay({ jobs: JOBS, end: world.now });
    for (const marks of up.values()) {
      expect(marks.slice(-10)).toEqual([
        true,
        null,
        null,
        null,
        null,
        true,
        true,
        true,
        true,
        true,
      ]);
    }
  }, 20_000);

  it('forgets a stop that ended more than a day ago', () => {
    const w = createWorld(NOW);
    stopPrometheus(w, true);
    w.now += HALF_HOUR;
    stopPrometheus(w, false);
    expect(w.prometheusStops).toEqual([{ from: NOW, to: NOW + HALF_HOUR }]);
    w.now += 25 * 3_600_000;
    stopPrometheus(w, true);
    stopPrometheus(w, false);
    expect(w.prometheusStops).toHaveLength(1);
    expect(w.prometheusStops[0]!.from).toBe(w.now);
  });
});
