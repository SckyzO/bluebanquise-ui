import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from '../db/database';
import { createRepository, type Repository } from '../db/repository';
import { LEASE_NOW, testLease, twoServers } from '../testing/lease';
import { createLease, isHeld, LeaseLost } from './lease';

describe('the lease, on a SQLite file', () => {
  let dir: string;
  let db: Database;
  let repository: Repository;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'bbui-lease-'));
    const deps = { appVersion: '0.5.0', now: () => LEASE_NOW, log: () => {} };
    db = await openDatabase({ engine: 'sqlite', path: join(dir, 'bbui.db') }, deps);
    repository = createRepository(db, () => {});
  });
  afterEach(async () => {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // One connection for both servers: the driver holds this whole process while it waits for a lock.
  const servers = () => twoServers([repository, repository]);

  testLease(async () => [repository, repository]);

  it('once given back, goes to the other server at once', async () => {
    const { clock, a, b } = servers();
    await a.hold();
    clock.at += 5000;
    await a.release();
    expect(await repository.worker()).toEqual({ holder: null, heartbeatAt: LEASE_NOW });
    await expect(a.asLeader(async () => {})).rejects.toBeInstanceOf(LeaseLost);
    expect(await b.hold()).toBe(true);
    // Too late to give back what another server has.
    await a.release();
    expect(await repository.worker()).toEqual({ holder: 'b', heartbeatAt: LEASE_NOW + 5000 });
  });

  it('has another term once it was lost, and not when it is renewed', async () => {
    const { clock, a, b } = servers();
    const terms = [a.term()];
    for (let tick = 0; tick < 3; tick++) {
      await a.hold();
      terms.push(a.term());
      clock.at += 10_000;
    }
    clock.at += 60_000;
    await b.hold();
    await a.hold();
    terms.push(a.term());
    await b.release();
    await a.hold();
    terms.push(a.term());
    expect(terms).toEqual([0, 1, 1, 1, 1, 2]);
  });

  it('is fresh for 30 s after each heartbeat, by the time of day', async () => {
    const { clock, a } = servers();
    expect(a.fresh()).toBe(false);
    await a.hold();
    clock.at += 30_000;
    expect(a.fresh()).toBe(true);
    clock.at += 1;
    expect(a.fresh()).toBe(false);
    await a.hold();
    expect(a.fresh()).toBe(true);
    // Set back by an hour, the clock no longer tells how old the heartbeat is.
    clock.at -= 3_600_000;
    expect(a.fresh()).toBe(false);
  });

  it('is not fresh once another server has the lease, or once given back', async () => {
    const { clock, a, b } = servers();
    await a.hold();
    clock.at += 60_000;
    await b.hold();
    expect(await a.hold()).toBe(false);
    expect([a.fresh(), b.fresh()]).toEqual([false, true]);
    await b.release();
    expect(b.fresh()).toBe(false);
  });

  it('is no fresher after a heartbeat that the database did not take', async () => {
    const clock = { at: LEASE_NOW };
    let isDown = false;
    const write: Repository['write'] = (work) =>
      isDown ? Promise.reject(new Error('no')) : repository.write(work);
    const a = createLease({ repository: { write }, holder: 'a', now: () => clock.at });
    await a.hold();
    isDown = true;
    clock.at += 20_000;
    await expect(a.hold()).rejects.toThrow('no');
    expect(a.fresh()).toBe(true);
    clock.at += 10_001;
    expect(a.fresh()).toBe(false);
  });

  it('a clock that was set back does not keep the lease for ever', async () => {
    const { clock, a, b } = servers();
    await a.hold();
    clock.at -= 60_000;
    expect(await b.hold()).toBe(false);
    clock.at -= 1;
    expect(await b.hold()).toBe(true);
  });

  it('writes the time without a worker, over 30 s', async () => {
    const { clock, a, b } = servers();
    const c = createLease({ repository, holder: 'c', now: () => clock.at });
    const gaps = () => repository.gapsSince(0);
    // A new database has no heartbeat to count from.
    await a.hold();
    clock.at += 30_000;
    await a.hold();
    await a.release();
    clock.at += 30_000;
    await b.hold();
    expect(await gaps()).toEqual([]);
    await b.release();
    clock.at += 30_001;
    await c.hold();
    expect(await gaps()).toEqual([{ from: LEASE_NOW + 60_000, to: LEASE_NOW + 90_001 }]);
  });

  it('a gap ends when a server takes the lease, or has it again', async () => {
    const { clock, a, b } = servers();
    await a.hold();
    clock.at += 30_001;
    await a.hold();
    clock.at += 70_000;
    await b.hold();
    clock.at += 10_000;
    await b.hold();
    const first = { from: LEASE_NOW, to: LEASE_NOW + 30_001 };
    const second = { from: first.to, to: first.to + 70_000 };
    expect(await repository.gapsSince(0)).toEqual([first, second]);
    expect(await repository.gapsSince(first.to)).toEqual([first, second]);
    expect(await repository.gapsSince(first.to + 1)).toEqual([second]);
    expect(await repository.gapsSince(second.to + 1)).toEqual([]);
  });

  it('leaves the revision of the store alone', async () => {
    const { clock, a } = servers();
    await a.hold();
    clock.at += 40_000;
    await a.hold();
    await a.release();
    expect(await repository.gapsSince(0)).toHaveLength(1);
    expect(await repository.revision()).toBe(0);
  });

  it('writes nothing once it was given back, though the database did not answer', async () => {
    const lost = createLease({
      repository: {
        write: async (work) => {
          if (broken) throw new Error('gone');
          return repository.write(work);
        },
      },
      holder: 'a',
      now: () => LEASE_NOW,
    });
    let broken = false;
    await lost.hold();
    broken = true;
    await expect(lost.release()).rejects.toThrow('gone');
    broken = false;
    await expect(lost.asLeader((rows) => rows.moveRevision())).rejects.toBeInstanceOf(LeaseLost);
    expect(await lost.hold()).toBe(false);
    expect(await repository.revision()).toBe(0);
  });

  it('reads the clock once the database lets it write', async () => {
    const clock = { at: LEASE_NOW };
    const lease = createLease({ repository, holder: 'a', now: () => clock.at });
    let holding: Promise<boolean> | undefined;
    await repository.write(async (rows) => {
      holding = lease.hold();
      await rows.revision();
      clock.at += 5000;
    });
    expect(await holding).toBe(true);
    expect(await repository.worker()).toEqual({ holder: 'a', heartbeatAt: LEASE_NOW + 5000 });
  });
});

describe('isHeld', () => {
  const at = 1_000_000;
  it.each([
    ['a heartbeat of now', 'a', at, true],
    ['one of a minute ago', 'a', at - 60_000, false],
    ['one of just under a minute ago', 'a', at - 59_999, true],
    ['one of a clock that was set back a little', 'a', at + 60_000, true],
    ['one of a clock that was set back', 'a', at + 60_001, false],
    ['a lease given back', null, at, false],
    ['a database that no server has worked on', null, null, false],
  ])('%s: %s, %s gives %s', (_name, holder, heartbeatAt, held) => {
    expect(isHeld({ holder, heartbeatAt }, at)).toBe(held);
  });
});
