import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { endedKeys, untimedKeys } from '../../src/data/signals';
import { probeLoop } from '../../src/sim/supervision';
import { advance, host } from '../../src/sim/world';
import { CLUSTER_NOW, MINUTE, startCluster, type Cluster } from '../testing/cluster';
import { createFirstSeenStep } from './firstSeen';
import type { WorkerStep } from './worker';

const HOUR = 60 * MINUTE;
const DRAIN = 'c001|slurm:drain:IB link';
const DMESG = 'ssh_check_dmesg_errors';
const LISTS = ['supervision/api/hosts', 'slurm/api/hosts', 'slurm/api/jobs'];

// Some play an hour of the cluster: about 2 s here, more than twice that on a GitHub runner.
describe('createFirstSeenStep', { timeout: 20_000 }, () => {
  let cluster: Cluster;
  let step: WorkerStep;
  /** How many times the server has taken the lease. */
  let term: number;

  beforeEach(async () => {
    cluster = await startCluster();
    // Every host is probed again within the minute, so what is not stale is 3 minutes old at most.
    cluster.world.packs.supervision.refresh = 60;
    // Nothing fails, and every node answers.
    for (const h of cluster.world.hosts) {
      h.faults = {};
      Object.assign(h.power, { state: 'on', detail: '', lost: false });
    }
    const { lease, packs, stop } = cluster.server();
    term = 1;
    step = createFirstSeenStep({
      lease: { asLeader: lease.asLeader, term: () => term },
      repository: cluster.repository,
      fault: packs.fault,
      now: () => cluster.site.at,
      log: (line) => void cluster.site.lines.push(line),
      stop: stop.signal,
    });
  });
  afterEach(() => cluster.close());

  /** Ticks every 10 s for as long. `plans` is the step before this one, which may wait for the packs. */
  async function run(ms: number, plans = async () => {}): Promise<void> {
    for (const end = cluster.site.at + ms; cluster.site.at < end;) {
      cluster.site.at += 10_000;
      // The daemon of Supervision, which the world leaves to its caller.
      probeLoop(cluster.world, cluster.world.now);
      await cluster.tick();
      await plans();
      await step(cluster.server().seen);
    }
  }
  const held = async () =>
    Object.fromEntries(
      [...(await cluster.repository.firstSeen())].map(([key, { at }]) => [key, at])
    );
  /** How many times each list was asked for since the last call. */
  function listsRead(): number[] {
    const read = LISTS.map((list) => cluster.site.calls.filter(({ path }) => path === list).length);
    cluster.site.calls = [];
    return read;
  }
  const slurm = (name: string) => host(cluster.world, name).slurm!;
  const sup = (name: string) => host(cluster.world, name).sup;
  /** A drain whose time Slurm does not give. */
  const drain = (name: string, reason = 'IB link') =>
    Object.assign(slurm(name), { drain: true, reason: `[jdoe] ${reason}`, reasonAt: null });
  const resume = (name: string) => Object.assign(slurm(name), { drain: false, reason: '' });

  it('dates a drain with no time of its own, and a node that Slurm lost, with no page open', async () => {
    drain('c001');
    // Slurm knows when: nobody needs to.
    Object.assign(drain('c002'), { reasonAt: CLUSTER_NOW });
    host(cluster.world, 'c003').power.state = 'off';
    // Supervision, which would drain it with a time, does not probe it.
    sup('c003').probed = false;
    await run(MINUTE);
    const keys = await held();
    expect(Object.keys(keys).filter((key) => key.includes('|slurm:'))).toEqual([
      DRAIN,
      'c003|slurm:down:',
    ]);
    expect(keys[DRAIN]).toBeGreaterThan(CLUSTER_NOW);
    expect(keys[DRAIN]).toBeLessThanOrEqual(CLUSTER_NOW + MINUTE);
  });

  it('forgets a drain once the node is back, so that the next one has a time of its own', async () => {
    drain('c001');
    await run(5 * MINUTE);
    const first = (await held())[DRAIN]!;
    resume('c001');
    await run(3 * MINUTE);
    expect(await held()).toEqual({});
    drain('c001');
    await run(3 * MINUTE);
    expect((await held())[DRAIN]).toBeGreaterThan(first + 5 * MINUTE);
  });

  // The page forgets the key of a node that is back, and the drain that comes next has the same text.
  it.each([
    ['', [], 2 * MINUTE],
    [', while the lists are left alone', [], MINUTE],
    [', beside another drain', ['c002'], MINUTE],
  ])('dates a drain that comes back the same after a page forgot it%s', async (_, others, ms) => {
    for (const name of ['c001', ...others]) drain(name);
    await run(MINUTE);
    const first = (await held())[DRAIN]!;
    resume('c001');
    await cluster.repository.write((rows) => rows.dropFirstSeen([DRAIN]));
    await run(ms);
    expect(await held()).not.toHaveProperty([DRAIN]);
    drain('c001');
    await run(3 * MINUTE);
    expect((await held())[DRAIN]).toBeGreaterThan(first + ms);
  });

  it('forgets a check once it passes and the error is acknowledged', async () => {
    host(cluster.world, 'c001').faults[DMESG] = 'an error';
    await run(5 * MINUTE);
    expect(Object.keys(await held())).toEqual([`c001|check:${DMESG}`]);
    host(cluster.world, 'c001').faults = {};
    await run(5 * MINUTE);
    // The error it latched waits for a person: the issue goes on.
    expect(Object.keys(await held())).toContain(`c001|check:${DMESG}`);
    sup('c001').latched = false;
    resume('c001');
    await run(12 * MINUTE);
    expect(await held()).toEqual({});
  });

  it('keeps the time of a check that could not be checked since, which the summary calls ok', async () => {
    const key = `c001|check:${DMESG}`;
    await cluster.repository.write((rows) =>
      rows.sendFirstSeen([key], CLUSTER_NOW - HOUR, CLUSTER_NOW)
    );
    cluster.site.intercept = () => {
      sup('c001').notChecked = { [DMESG]: 'no answer' };
    };
    await run(HOUR);
    expect(await held()).toEqual({ [key]: CLUSTER_NOW - HOUR });
    // It looked over at each round: the lists were asked for once, then every ten minutes.
    expect(listsRead()).toEqual([6, 6, 6]);
  });

  it('keeps the time of a check that fails again between the summary and the list', async () => {
    const key = `c001|check:${DMESG}`;
    await cluster.repository.write((rows) =>
      rows.sendFirstSeen([key], CLUSTER_NOW - HOUR, CLUSTER_NOW)
    );
    const c001 = host(cluster.world, 'c001');
    cluster.site.intercept = ({ path }) => {
      if (c001.faults[DMESG] !== undefined) return;
      // The summary says ok: the pass could not check it. Another pass runs before the list is read.
      c001.sup.notChecked = { [DMESG]: 'no answer' };
      if (path !== 'supervision/api/hosts') return;
      c001.faults[DMESG] = 'an error';
      const failed = { [DMESG]: 'an error' };
      Object.assign(c001.sup, { failed, notChecked: {}, latched: true, last: cluster.world.now });
    };
    await run(10 * MINUTE);
    expect(c001.faults[DMESG]).toBe('an error');
    expect(await held()).toMatchObject({ [key]: CLUSTER_NOW - HOUR });
  });

  it('keeps for more than a day the time of a check that fails behind another', async () => {
    const key = 'c001|check:ssh_check_services';
    const sentAt = CLUSTER_NOW - 24 * HOUR + 5 * MINUTE;
    await cluster.repository.write((rows) => rows.sendFirstSeen([key], sentAt - HOUR, sentAt));
    const c001 = host(cluster.world, 'c001');
    c001.faults = { [DMESG]: 'an error', ssh_check_services: 'an error' };
    await run(20 * MINUTE);
    expect(Object.keys(c001.sup.failed)).toEqual([DMESG, 'ssh_check_services']);
    expect(await held()).toMatchObject({ [key]: sentAt - HOUR });
    expect(Object.keys(await held())).toContain(`c001|check:${DMESG}`);
  });

  it('a pack that says nothing fresh adds no key and ends none', async () => {
    drain('c001');
    await run(MINUTE);
    const before = await held();
    cluster.world.packs.slurm.frozen = true;
    await run(3 * MINUTE);
    drain('c002');
    resume('c001');
    await run(20 * MINUTE);
    expect(await held()).toEqual(before);
  });

  it('asks for no list while there is nothing to keep, and seldom while nothing changes', async () => {
    await run(HOUR);
    expect(listsRead()).toEqual([0, 0, 0]);
    drain('c001');
    await run(MINUTE);
    expect(listsRead()).toEqual([1, 1, 1]);
    const revision = await cluster.repository.revision();
    await run(HOUR);
    expect(listsRead()).toEqual([6, 6, 6]);
    // The board shows the times alone: that a key was sent again changes nothing on it.
    expect(await cluster.repository.revision()).toBe(revision);
    const { lastSent } = (await cluster.repository.firstSeen()).get(DRAIN)!;
    expect(cluster.site.at - lastSent).toBeLessThanOrEqual(10 * MINUTE + 30_000);
  });

  it('asks for the lists every two minutes at most, though something changes at every round', async () => {
    let n = 0;
    for (const end = cluster.site.at + 20 * MINUTE; cluster.site.at < end;) {
      drain(`c${String(++n).padStart(3, '0')}`);
      await run(30_000);
    }
    const [supervision] = listsRead();
    expect(supervision).toBeGreaterThan(8);
    expect(supervision).toBeLessThanOrEqual(10);
    expect(Object.keys(await held()).length).toBeGreaterThan(30);
  });

  it('the first time of a key that reaches the store stays, of a page or of the worker', async () => {
    const at = CLUSTER_NOW - 5 * MINUTE;
    await cluster.repository.write((rows) => rows.sendFirstSeen([DRAIN], at, at));
    drain('c001');
    drain('c002');
    await run(MINUTE);
    const kept = await held();
    expect(kept[DRAIN]).toBe(at);
    const other = kept['c002|slurm:drain:IB link']!;
    expect(other).toBeGreaterThan(CLUSTER_NOW);
    // The page sends it later: the time of the worker stays.
    const now = cluster.site.at;
    await cluster.repository.write((rows) =>
      rows.sendFirstSeen(['c002|slurm:drain:IB link'], now, now)
    );
    expect(await held()).toEqual(kept);
  });

  it('takes more keys than a report of a page, and drops those that nobody sends any more', async () => {
    const many = Array.from({ length: 5001 }, (_, i) => `n${i}|slurm:drain:${'x'.repeat(100)}`);
    // Nobody has sent them for a day, but for five minutes.
    const sentAt = CLUSTER_NOW - 24 * HOUR + 5 * MINUTE;
    await cluster.repository.write((rows) => rows.sendFirstSeen(many, sentAt, sentAt));
    drain('c001');
    await run(MINUTE);
    expect((await cluster.repository.firstSeen()).size).toBe(5002);
    await run(11 * MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN]);
  });

  it('leaves out a key that the store cannot take, and keeps the others', async () => {
    drain('c001');
    drain('c002', 'y'.repeat(1001));
    drain('c003', 'a\0b');
    drain('c004', 'half \ud800');
    await run(HOUR);
    expect(Object.keys(await held())).toEqual([DRAIN, 'c004|slurm:drain:half \ufffd']);
    // A key that the database changes would be new every time.
    expect(await cluster.repository.revision()).toBe(1);
  });

  it('waits for the next round when Slurm was read again between its summary and its list', async () => {
    drain('c001');
    let isMoved = true;
    cluster.site.intercept = ({ path }) => {
      // The node is back when the list is read: its reason has gone.
      if (path === 'slurm/api/hosts' && isMoved) {
        cluster.world.packs.slurm.asOf += 1000;
        slurm('c001').reason = '';
      }
    };
    await run(30_000);
    expect(await held()).toEqual({});
    isMoved = false;
    drain('c001');
    await run(MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN]);
  });

  it('does not ask at each round while Slurm is always read again before its list', async () => {
    drain('c001');
    // The plans hold each round for longer than Slurm's pack takes to read Slurm again.
    let rounds = 0;
    await run(20 * MINUTE, async () => {
      if (cluster.server().seen!.startedAt !== cluster.site.at) return;
      rounds += 1;
      await cluster.pass(40_000);
      advance(cluster.world, cluster.site.at);
    });
    expect(await held()).toEqual({});
    const [checks, nodes, jobs] = listsRead();
    // Twice at first, then every two minutes, and never the two others.
    expect(rounds).toBeGreaterThan(15);
    expect(nodes).toBeGreaterThan(5);
    expect(nodes).toBeLessThanOrEqual(11);
    expect([checks, jobs]).toEqual([0, 0]);
    // They are over.
    await run(3 * MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN]);
  });

  it('writes nothing while a list does not answer, says it once, and asks every two minutes', async () => {
    drain('c001');
    cluster.site.intercept = ({ path }) =>
      path === 'supervision/api/hosts' ? new Response('no', { status: 502 }) : undefined;
    await run(HOUR);
    expect(await held()).toEqual({});
    expect(cluster.site.lines).toEqual([
      expect.stringMatching(/^the worker cannot keep when failures began: supervision: .*502/),
    ]);
    expect(listsRead()[0]).toBeLessThanOrEqual(30);
    cluster.site.intercept = () => {};
    await run(3 * MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN]);
    expect(cluster.site.lines.slice(1)).toEqual(['the worker keeps when failures began again']);
  });

  it('leaves lists that are slow alone for longer: they take a tenth of the time, whether they come or not', async () => {
    const { pass } = cluster;
    const asked = async (seconds: number, answer?: () => Response) => {
      cluster.site.intercept = async ({ path }) => {
        if (path !== 'supervision/api/hosts') return;
        await pass(seconds * 1000);
        return answer?.();
      };
      listsRead();
      let n = 0;
      for (const end = cluster.site.at + HOUR; cluster.site.at < end;) {
        drain(`c${String(++n).padStart(3, '0')}`, `cable ${cluster.site.at}`);
        await run(30_000);
      }
      return listsRead()[0];
    };
    // At once, then every 5 minutes, or a little more than 4.
    const failing = await asked(30, () => new Response('no', { status: 504 }));
    expect(failing).toBeGreaterThanOrEqual(10);
    expect(failing).toBeLessThanOrEqual(13);
    const slow = await asked(25);
    expect(slow).toBeGreaterThanOrEqual(12);
    expect(slow).toBeLessThanOrEqual(15);
    // One that fails at once is asked for every 2 minutes, as before.
    const quick = await asked(0, () => new Response('no', { status: 502 }));
    expect(quick).toBeGreaterThan(20);
    expect(quick).toBeLessThanOrEqual(30);
  });

  it('a clock that jumps while the lists are read does not make them wait for hours', async () => {
    drain('c001');
    let hasSlept = false;
    cluster.site.intercept = ({ path }) => {
      if (path !== 'supervision/api/hosts' || hasSlept) return;
      hasSlept = true;
      cluster.site.at += 3 * HOUR;
    };
    await run(MINUTE);
    expect(hasSlept).toBe(true);
    drain('c002');
    await run(15 * MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN, 'c002|slurm:drain:IB link']);
  });

  it('an account with the viewer level asks for one list every ten minutes, until it has the operator one', async () => {
    cluster.played.setLevel('viewer');
    drain('c001');
    await run(HOUR);
    expect(await held()).toEqual({});
    const [checks, nodes, jobs] = listsRead();
    expect(nodes).toBeGreaterThanOrEqual(5);
    expect(nodes).toBeLessThanOrEqual(7);
    expect([checks, jobs]).toEqual([0, 0]);
    // The line of the client, and no other.
    expect(cluster.site.lines).toHaveLength(1);
    cluster.played.setLevel('operator');
    await run(3 * MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN]);
  });

  it('sees that the account has the operator level, though Slurm names no node', async () => {
    // The rounds then ask Slurm's pack for nothing else that only an operator may read.
    for (const h of cluster.world.hosts) h.slurm = null;
    const { fault } = cluster.server().packs;
    cluster.played.setLevel('viewer');
    host(cluster.world, 'c001').faults[DMESG] = 'an error';
    await run(5 * MINUTE);
    expect(fault()).not.toBeNull();
    cluster.played.setLevel('operator');
    // Nothing is left to keep: the fault is over all the same.
    host(cluster.world, 'c001').faults = {};
    sup('c001').latched = false;
    await run(11 * MINUTE);
    expect(fault()).toBeNull();
  });

  it('says each outage of a list, though nothing was left to keep at the end of the last one', async () => {
    const fail = () => {
      cluster.site.intercept = ({ path }) =>
        path === 'supervision/api/hosts' ? new Response('no', { status: 502 }) : undefined;
    };
    fail();
    drain('c001');
    await run(3 * MINUTE);
    resume('c001');
    await run(3 * MINUTE);
    cluster.site.intercept = () => {};
    await run(10 * MINUTE);
    fail();
    drain('c001');
    await run(3 * MINUTE);
    const line = expect.stringMatching(/^the worker cannot keep when failures began: /);
    expect(cluster.site.lines).toEqual([line, line]);
  });

  it('a site without Slurm keeps the checks', async () => {
    cluster.played.remove('slurm');
    host(cluster.world, 'c001').faults[DMESG] = 'an error';
    await run(3 * MINUTE);
    expect(Object.keys(await held())).toEqual([`c001|check:${DMESG}`]);
    expect(listsRead().slice(1)).toEqual([0, 0]);
  });

  it('a job on a node set that BBUI cannot read hides nothing', async () => {
    drain('c001');
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/jobs'
        ? Response.json({
            jobs: [
              {
                job: 'j',
                action: 'drain',
                hosts: 'c[',
                by: 'x',
                started: 1,
                ended: 2,
                results: {},
              },
            ],
          })
        : undefined;
    await run(MINUTE);
    expect(Object.keys(await held())).toEqual([DRAIN]);
  });

  it('the jobs of the pack date a drain that Slurm gave another time, and spare a node just resumed', async () => {
    const ended = CLUSTER_NOW / 1000 - 60;
    const job = (action: string, name: string, reason?: string) => ({
      job: `${action}-${name}`,
      action,
      reason,
      hosts: name,
      by: 'jdoe',
      started: ended - 5,
      ended,
      results: { [name]: { ok: true, detail: '' } },
    });
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/jobs'
        ? Response.json({ jobs: [job('drain', 'c001', 'IB link'), job('resume', 'c003')] })
        : undefined;
    // Slurm lost both once drained, and wrote the time of the loss. No job is left of the second.
    for (const name of ['c001', 'c002']) {
      Object.assign(drain(name, 'IB link : Not responding'), { reasonAt: CLUSTER_NOW });
    }
    // Neither answers, and one was resumed a minute ago.
    for (const name of ['c003', 'c004']) {
      host(cluster.world, name).power.state = 'off';
      sup(name).probed = false;
    }
    await run(MINUTE);
    const keys = Object.keys(await held()).filter((key) => key.includes('|slurm:'));
    expect(keys).toEqual(['c002|slurm:drain:IB link', 'c004|slurm:down:']);
  });

  it('leaves a key alone that a page sent while the lists were read', async () => {
    drain('c001');
    const { repository, site } = cluster;
    const at = CLUSTER_NOW - 5 * MINUTE;
    let revision: number | null = null;
    site.intercept = async ({ path }) => {
      if (path !== 'slurm/api/hosts' || revision !== null) return;
      await repository.write(async (rows) => {
        await rows.sendFirstSeen([DRAIN], at, site.at);
        await rows.moveRevision();
      });
      revision = await repository.revision();
    };
    await run(MINUTE);
    expect(revision).not.toBeNull();
    expect(await held()).toEqual({ [DRAIN]: at });
    // Nothing is new for the pages.
    expect(await repository.revision()).toBe(revision);
  });

  it('writes nothing from a round that is too old', async () => {
    host(cluster.world, 'c001').faults[DMESG] = 'an error';
    probeLoop(cluster.world, CLUSTER_NOW);
    cluster.site.intercept = async ({ path }) => {
      // Not so long that Supervision says nothing fresh any more.
      if (path === 'supervision/api/hosts') await cluster.pass(100_000);
    };
    await run(10_000);
    expect(listsRead()[0]).toBe(1);
    expect(await held()).toEqual({});
  });

  it('a server that takes the lease again reads all again', async () => {
    drain('c001');
    await run(MINUTE);
    listsRead();
    term += 1;
    await run(30_000);
    expect(listsRead()).toEqual([1, 1, 1]);
  });

  it('forgets a check that passes beside one that fails, once nothing is latched', async () => {
    const c001 = host(cluster.world, 'c001');
    c001.faults[DMESG] = 'an error';
    await run(MINUTE);
    c001.faults = { ssh_check_services: 'an error' };
    cluster.site.intercept = () => void (c001.sup.latched = false);
    await run(7 * MINUTE);
    expect(Object.keys(await held())).toEqual(['c001|check:ssh_check_services']);
  });

  it('sends the keys that a page sends', async () => {
    drain('c001');
    host(cluster.world, 'c002').faults[DMESG] = 'an error';
    host(cluster.world, 'c003').power.state = 'off';
    // The last tick is one that reads: Slurm has not been read again since.
    await run(MINUTE + 10_000);
    const snapshot = await cluster.server().seen!.withLists();
    if (snapshot === null || 'silent' in snapshot) throw new Error('no list');
    const firstSeen = new Map(Object.entries(await held()));
    const page = { ...snapshot, board: { firstSeen } };
    expect(untimedKeys(page).length).toBeGreaterThan(2);
    expect([...firstSeen.keys()].sort()).toEqual(untimedKeys(page));
    expect(endedKeys(page)).toEqual([]);
  });
});
