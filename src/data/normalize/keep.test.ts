import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import slurmrestdJobs from '../fixtures/slurmrestd-jobs.json';
import { DEFAULT_ALERT_RULES } from '../hostOf';
import type { Host, InventoryHost, PackId, ReadFailure } from '../model';
import type { PackJob, SlurmHosts, SlurmrestdJobs, SummaryV1, SupervisionHosts } from '../wire';
import { share } from '../../live/share';
import { mulberry32 } from '../../sim/rng';
import { fromWire, type Refresh } from './index';
import { createKeep, type Keep } from './keep';
import { NO_PART, NO_PARTS, type Part, type WireParts } from './parts';

const REFRESH: Refresh = { alertmanager: 15, prometheus: 15, loki: 60 };
const PACKS = ['supervision', 'operation', 'slurm'] as const satisfies readonly PackId[];
const START = 1_794_746_790_000;
const SECOND = 1_000;

const read = (
  parts: WireParts,
  now: number,
  judgedAt: ReadonlyMap<PackId, number> | undefined,
  keep?: Keep
) => fromWire(parts, now, REFRESH, DEFAULT_ALERT_RULES, 'Asia/Tokyo', judgedAt, keep);

/** The answers of a site of a dozen hosts, drawn: each call gives another. */
function answersOf(draw: () => number) {
  const oneOf = <T>(list: readonly T[]): T => list[Math.floor(draw() * list.length)]!;
  const some = <T>(list: readonly T[]): T[] => list.filter(() => draw() < 0.8);
  const NAMES = Array.from({ length: 12 }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
  const TEXTS = {
    supervision: ['ok', 'failed: ssh, disk', 'error not acknowledged', 'never probed'],
    operation: ['on', 'off', 'BMC error: Redfish timeout', 'power state not read yet'],
    slurm: ['idle', 'mixed', 'idle*', 'down* (not responding): x', 'drained: [jdoe] DIMM'],
  };
  const STATES = ['ok', 'error', 'maintenance', 'unknown'] as const;
  /** In seconds, at most two minutes before `now`: 3 × the refresh of a pack is 90 s. */
  const age = (now: number) => Math.floor(now / 1000) - Math.floor(draw() * 120);
  const summary = (pack: PackId, now: number): SummaryV1 => ({
    contract: 1,
    pack,
    version: '1.0.0',
    as_of: age(now),
    refresh: 30,
    cluster: { state: 'ok', text: '3 ok, 1 running, 0 pending jobs' },
    hosts: Object.fromEntries(
      some(NAMES).map((name) => [
        name,
        { state: oneOf(STATES), text: oneOf(TEXTS[pack]), url: '', as_of: age(now) },
      ])
    ),
  });
  const supervisionHosts = (): SupervisionHosts => ({
    hosts: some(NAMES).map((host) => ({
      host,
      group: 'fn_compute',
      state: oneOf(STATES),
      latched: draw() < 0.5,
      maintenance: false,
      last_probe: draw() < 0.5 ? null : '2026-11-15T09:26:00Z',
      failed: draw() < 0.5 ? [] : ['ssh'],
      not_checked: draw() < 0.5 ? [] : ['disk'],
    })),
    counts: { ok: 0, error: 0, maintenance: 0, unknown: 0 },
  });
  const slurmHosts = (now: number): SlurmHosts => ({
    hosts: some(NAMES).map((host) => ({
      host,
      group: 'fn_compute',
      slurm_state: 'idle',
      reason: oneOf(['', 'Not responding', '[jdoe] DIMM', '[jdoe] DIMM : Not responding']),
      reason_time: draw() < 0.5 ? '' : '2026-11-15T09:26:00',
      partitions: ['cpu'],
      state: 'ok',
      text: '',
      drained: false,
      as_of: age(now),
    })),
    counts: { ok: 0, error: 0, maintenance: 0, unknown: 0 },
    cpus: { allocated: 0, idle: 0, other: 0, total: 0 },
    jobs: { running: 0, pending: 0 },
    as_of: draw() < 0.1 ? null : age(now),
    error: null,
    refresh: 30,
  });
  let ids = 0;
  const jobs = (now: number): PackJob[] =>
    some(NAMES).map((host) => {
      const started = age(now) - 60;
      return {
        job: `j-${++ids}`,
        action: oneOf(['drain', 'resume']),
        hosts: host,
        by: 'jdoe',
        state: 'success',
        message: '',
        started,
        ended: draw() < 0.2 ? null : started + 5,
        reason: 'DIMM',
      };
    });
  const inventory = (): InventoryHost[] =>
    some(NAMES).map((name) => ({
      name,
      group: 'fn_compute',
      hw: null,
      os: null,
      rack: oneOf(['r01', 'r02']),
      rackGroup: null,
      island: null,
      ip: null,
      ibIp: null,
      bmcIp: null,
    }));
  const failure = (now: number): ReadFailure | null =>
    oneOf([
      null,
      ...(['down', 'absent'] as const).map((kind) => ({
        kind,
        message: 'x',
        since: now - 60 * SECOND,
        count: oneOf([1, 2]),
        refusedLogin: false,
      })),
    ]);
  const batchJobs = (): SlurmrestdJobs => {
    const all = slurmrestdJobs as SlurmrestdJobs;
    return { ...all, jobs: some(all.jobs) };
  };
  return {
    draw,
    oneOf,
    summary,
    supervisionHosts,
    slurmHosts,
    jobs,
    batchJobs,
    inventory,
    failure,
  };
}

/** The parts after one more answer, or one more failure, of one of the reads. */
function nextOf(before: WireParts, now: number, site: ReturnType<typeof answersOf>): WireParts {
  const answered = <T>(data: T): Part<T> => ({ data, at: now, failure: null });
  const pack = site.oneOf(PACKS);
  const failed = <T>(part: Part<T>): Part<T> => ({ ...part, failure: site.failure(now) });
  const { summaries, packJobs } = before;
  return site.oneOf<() => WireParts>([
    () => ({ ...before, inventory: answered(site.inventory()) }),
    () => ({ ...before, summaries: { ...summaries, [pack]: answered(site.summary(pack, now)) } }),
    () => ({ ...before, summaries: { ...summaries, [pack]: failed(summaries[pack]) } }),
    () => ({ ...before, summaries: { ...summaries, [pack]: failed(NO_PART) } }),
    () => ({ ...before, supervisionHosts: answered(site.supervisionHosts()) }),
    () => ({ ...before, slurmHosts: answered(site.slurmHosts(now)) }),
    () => ({ ...before, packJobs: { ...packJobs, [pack]: answered(site.jobs(now)) } }),
    () => ({ ...before, jobs: answered(site.batchJobs()) }),
  ])();
}

describe('what a source keeps of the answers that did not change', () => {
  afterEach(() => void vi.unstubAllGlobals());

  /** Reads drawn sites with a memory and without: they must agree. How often the hosts were kept. */
  function compare(seeds: number) {
    let kept = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const site = answersOf(mulberry32(seed));
      const keep = createKeep(share);
      let now = START;
      let parts: WireParts = NO_PARTS;
      let judgedAt: ReadonlyMap<PackId, number> | undefined;
      let last: unknown;
      for (let step = 0; step < 100; step++) {
        // One in two steps is of time alone: forward, or back, as a clock that is set again.
        if (site.draw() < 0.5) parts = nextOf(parts, now, site);
        else now += Math.floor((site.draw() - 0.3) * 40 * SECOND);
        if (site.draw() < 0.1) {
          judgedAt = site.oneOf([undefined, new Map([[site.oneOf(PACKS), now - 45 * SECOND]])]);
        }
        const made = read(parts, now, judgedAt, keep);
        expect(made, `seed ${seed}, step ${step}`).toEqual(read(parts, now, judgedAt));
        if (made.hosts === last) kept += 1;
        last = made.hosts;
      }
    }
    return kept;
  }

  it('gives what is made anew, whatever answers, fails or grows old', () => {
    const kept = compare(40);
    // It compares nothing if nothing is kept, or if all is.
    expect(kept).toBeGreaterThan(400);
    expect(kept).toBeLessThan(3_600);
    // 4,000 snapshots, each compared with one made anew.
  }, 20_000);

  it.each([
    ['all', () => 1, 4],
    ['some', mulberry32(4), 1],
  ])('only works more once %s of the answers it knew have left the memory', (_, draw, times) => {
    const Real = WeakRef;
    // The garbage collector, at its worst: it takes what is asked for the moment before.
    class Emptied<T extends object> extends Real<T> {
      override deref = () => (draw() > 0.98 ? undefined : super.deref());
    }
    vi.stubGlobal('WeakRef', Emptied);
    compare(10);
    const make = vi.fn(() => ['c001']);
    const keep = createKeep(share);
    const answer = {};
    for (let i = 0; i < 4; i++) expect(keep('hosts', [answer], make)).toEqual(['c001']);
    expect(make).toHaveBeenCalledTimes(times);
  });

  it('gives the same hosts while the passes of Supervision change nothing but their times', () => {
    const [first] = answersOf(mulberry32(1)).inventory();
    const inventory = { data: [{ ...first!, name: 'c001' }], at: START, failure: null };
    const keep = createKeep(share);
    /** What is shown when the summary tells the pass of `summed` and the list that of `listed`. */
    const shownAt = (summed: number, listed: number) => {
      const summary = answersOf(mulberry32(1)).summary('supervision', START);
      summary.hosts = { c001: { state: 'ok', text: 'ok', url: '', as_of: summed / 1000 } };
      const host = {
        ...{ host: 'c001', group: 'fn_compute', state: 'ok' as const, latched: false },
        ...{ maintenance: false, last_probe: new Date(listed).toISOString(), failed: [] },
      };
      const list = { hosts: [host], counts: { ok: 1, error: 0, maintenance: 0, unknown: 0 } };
      const parts: WireParts = {
        ...NO_PARTS,
        inventory,
        summaries: {
          ...NO_PARTS.summaries,
          supervision: { data: summary, at: START, failure: null },
        },
        supervisionHosts: { data: list, at: START, failure: null },
      };
      return read(parts, START + 30 * SECOND, undefined, keep);
    };
    const before = shownAt(START, START);
    const between = shownAt(START + 20 * SECOND, START);
    expect(between.otherPasses.get('c001')).toEqual({ failed: [], isOlder: true });
    expect(between.hosts).toBe(before.hosts);
    expect(shownAt(START + 20 * SECOND, START + 20 * SECOND).hosts).toBe(before.hosts);
  });

  it('turns the hosts of a silent pack old at the same millisecond as without it', () => {
    const site = answersOf(mulberry32(1));
    const summary = site.summary('operation', START);
    const asOf = START / 1000;
    summary.hosts = Object.fromEntries(
      ['c001', 'c002'].map((name, i) => [
        name,
        { state: 'ok', text: 'on', url: '', as_of: asOf + i },
      ])
    );
    const inventory = site.inventory().slice(0, 1);
    const hosts = ['c001', 'c002'].map((name) => ({ ...inventory[0]!, name }));
    const parts: WireParts = {
      ...NO_PARTS,
      inventory: { data: hosts, at: START, failure: null },
      summaries: { ...NO_PARTS.summaries, operation: { data: summary, at: START, failure: null } },
    };
    const keep = createKeep(share);
    const statesAt = (now: number) =>
      read(parts, now, undefined, keep).hosts.map((h) => h.packs.operation);
    const limit = START + 90 * SECOND;
    expect(statesAt(START)).toEqual(['ok', 'ok']);
    expect(statesAt(limit)).toEqual(['ok', 'ok']);
    expect(statesAt(limit + 1)).toEqual(['unknown', 'ok']);
    expect(statesAt(limit + SECOND)).toEqual(['unknown', 'ok']);
    expect(statesAt(limit + SECOND + 1)).toEqual(['unknown', 'unknown']);
    expect(statesAt(limit)).toEqual(['ok', 'ok']);
  });

  it('gives the same lists while only the tools answer and nothing grows old', () => {
    const site = answersOf(mulberry32(2));
    const keep = createKeep(share);
    const answered = <T>(data: T): Part<T> => ({ data, at: START, failure: null });
    const parts: WireParts = {
      ...NO_PARTS,
      inventory: answered(site.inventory()),
      supervisionHosts: answered(site.supervisionHosts()),
      jobs: answered(slurmrestdJobs as SlurmrestdJobs),
    };
    const first = read(parts, START, undefined, keep);
    const next = read({ ...parts, alerts: answered([]) }, START + SECOND, undefined, keep);
    expect(next.now).toBe(START + SECOND);
    for (const name of ['hosts', 'actions', 'jobs'] as const) {
      expect(next[name], name).toBe(first[name]);
    }
  });

  it('holds the very lists that the screens have, whatever answers', () => {
    const site = answersOf(mulberry32(3));
    const keep = createKeep(share);
    const answered = <T>(data: T): Part<T> => ({ data, at: START, failure: null });
    const inventory = site.inventory();
    const summary = site.summary('slurm', START);
    const packJobs = site.jobs(START);
    const jobs = slurmrestdJobs as SlurmrestdJobs;
    let shown: ReturnType<typeof read> | null = null;
    /** One more answer of each read, and what the screens have after it. */
    const next = (slurmHosts: SlurmHosts) => {
      const parts: WireParts = {
        ...NO_PARTS,
        inventory: answered(structuredClone(inventory)),
        summaries: { ...NO_PARTS.summaries, slurm: answered(structuredClone(summary)) },
        slurmHosts: answered(structuredClone(slurmHosts)),
        jobs: answered(structuredClone(jobs)),
        packJobs: { ...NO_PARTS.packJobs, slurm: answered(structuredClone(packJobs)) },
      };
      const kept = read(parts, START, undefined, keep);
      shown = share(shown, kept);
      for (const name of ['hosts', 'actions', 'jobs'] as const) {
        expect(kept[name], name).not.toEqual([]);
        expect(shown[name], name).toBe(kept[name]);
      }
      return shown;
    };
    const slurmHosts = site.slurmHosts(START);
    const first = next(slurmHosts);
    const same = next(slurmHosts);
    for (const name of ['hosts', 'actions', 'jobs'] as const) {
      expect(same[name], name).toBe(first[name]);
    }
    const one = first.hosts.find((h) => h.partitions.length > 0)!.name;
    const moved = slurmHosts.hosts.map((h) => (h.host === one ? { ...h, partitions: ['gpu'] } : h));
    const changed = next({ ...slurmHosts, hosts: moved });
    const isKept = (h: Host, i: number) => h === first.hosts[i];
    expect(changed.hosts.filter((h, i) => !isKept(h, i)).map((h) => h.name)).toEqual([one]);
  });

  it('gives what is made as it is, without a way to compare it', () => {
    const keep = createKeep();
    const made = [{ name: 'c001' }];
    expect(keep('hosts', [1], () => [{ name: 'c001' }])).toEqual(made);
    expect(keep('hosts', [2], () => made)).toBe(made);
  });

  it('lets go of an answer that another has replaced, before the next snapshot', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const keep = createKeep(share);
    let answer: { hosts: string[] } | null = { hosts: ['c001'] };
    const held = new WeakRef(answer);
    const hosts = keep('hosts', [answer, null, 'UTC'], () => [...answer!.hosts]);
    const isHeld = async () => {
      // A WeakRef holds its object until the task ends.
      await new Promise((done) => setTimeout(done));
      collect();
      return held.deref() !== undefined;
    };
    expect(await isHeld()).toBe(true);
    expect(keep('hosts', [answer, null, 'UTC'], () => [])).toBe(hosts);
    answer = null;
    expect(await isHeld()).toBe(false);
    // Nothing now is not the answer that has gone.
    expect(keep<string[]>('hosts', [undefined, null, 'UTC'], () => [])).toEqual([]);
  });
});
