import { expect, it } from 'vitest';
import type { Repository } from '../db/repository';
import { createLease, LeaseLost } from '../worker/lease';

// What the tests of the lease share on both engines.

export const LEASE_NOW = 1_766_000_000_000;

/** Two servers on one empty database, `a` and `b`, with one clock. */
export function twoServers([first, second]: readonly [Repository, Repository]) {
  const clock = { at: LEASE_NOW };
  const now = () => clock.at;
  return {
    clock,
    a: createLease({ repository: first, holder: 'a', now }),
    b: createLease({ repository: second, holder: 'b', now }),
  };
}

/** `open` gives what each of two servers has of one empty database. */
export function testLease(open: () => Promise<readonly [Repository, Repository]>): void {
  it('one server holds, and the other takes over 60 s after its last heartbeat', async () => {
    const { clock, a, b } = twoServers(await open());
    expect(await a.hold()).toBe(true);
    expect(await b.hold()).toBe(false);
    clock.at += 10_000;
    expect(await a.hold()).toBe(true);
    clock.at += 59_000;
    expect(await b.hold()).toBe(false);
    clock.at += 1000;
    expect(await b.hold()).toBe(true);
    expect(await a.hold()).toBe(false);
  });

  it('gives the lease to one of two servers that ask at once', async () => {
    const { a, b } = twoServers(await open());
    expect((await Promise.all([a.hold(), b.hold()])).sort()).toEqual([false, true]);
  });

  it('a heartbeat, a release and a new leader leave the time Slurm was seen', async () => {
    const repositories = await open();
    const { clock, a, b } = twoServers(repositories);
    const [repository] = repositories;
    await a.hold();
    expect(await repository.slurmSeen()).toBeNull();
    await a.asLeader((rows) => rows.setSlurmSeen(LEASE_NOW - 5));
    clock.at += 10_000;
    await a.hold();
    expect(await repository.slurmSeen()).toBe(LEASE_NOW - 5);
    await a.release();
    await b.hold();
    expect(await repository.slurmSeen()).toBe(LEASE_NOW - 5);
    expect(await repository.worker()).toEqual({ holder: 'b', heartbeatAt: LEASE_NOW + 10_000 });
  });

  it('a lease lost during a call writes nothing', async () => {
    const repositories = await open();
    const { clock, a, b } = twoServers(repositories);
    const claim = { hosts: ['c017'], by: 'jdoe', since: LEASE_NOW };
    await a.hold();
    await a.asLeader((rows) => rows.addClaim(claim));
    clock.at += 61_000;
    expect(await b.hold()).toBe(true);
    const late = a.asLeader((rows) => rows.addClaim({ ...claim, hosts: ['c018'] }));
    await expect(late).rejects.toBeInstanceOf(LeaseLost);
    expect(await repositories[0].claims()).toEqual([{ ...claim, id: 'c-1' }]);
  });
}
