import type { Reads, Repository, WorkerRow, Writes } from '../db/repository';

/** How often the worker renews its lease, ms. */
export const TICK_MS = 10_000;
/** The age at which a heartbeat no longer keeps the lease from another server, ms. */
const LEASE_MS = 60_000;
/** The longest time between two heartbeats that is not written as a gap, ms. */
const GAP_MS = 30_000;
/**
 * The age of a heartbeat after which this server asks nothing more of the packs, ms: a call may take
 * 30 s, and another server takes the lease after 60.
 */
const FRESH_MS = 30_000;

/** Whether a server has the lease at `now`: a heartbeat far in the future is from before a clock was set back. */
export function isHeld({ holder, heartbeatAt }: WorkerRow, now: number): boolean {
  if (holder === null || heartbeatAt === null) return false;
  const age = now - heartbeatAt;
  return age < LEASE_MS && age >= -LEASE_MS;
}

/** Another server does the store's work now. */
export class LeaseLost extends Error {
  override name = 'LeaseLost';
}

export type Lease = {
  /** Takes the lease, or renews it. False when another server holds it. */
  hold(): Promise<boolean>;
  /** `Repository.write`, which rejects with `LeaseLost`, nothing written, without the lease. */
  asLeader<T>(work: (rows: Reads & Writes) => Promise<T>): Promise<T>;
  /** Gives it back for good: the next server takes it at once. The heartbeat stays, for the gap. */
  release(): Promise<void>;
  /** Changes each time this server takes the lease, and not when it renews it. */
  term(): number;
  /**
   * Whether the last heartbeat of this server is recent, by the time of day: a monotonic clock may
   * stop with the machine. A server that was frozen finds out here that it may have lost the lease.
   */
  fresh(): boolean;
};

type Deps = {
  repository: Pick<Repository, 'write'>;
  /** Names this start of the server, and no other. */
  holder: string;
  /** The time of day, ms, which the servers of one database share. */
  now(): number;
};

/** The lease of the worker: one server per database does the store's work. */
export function createLease({ repository, holder, now }: Deps): Lease {
  /** From then on this server writes nothing more, though the database may not have heard of it. */
  let released = false;
  let term = 0;
  /** The last heartbeat that the database took, null without the lease. */
  let heldAt: number | null = null;
  /** Gives the time of the heartbeat, null when another server holds the lease. */
  const beat = () =>
    repository.write(async (rows) => {
      if (released) return null;
      const last = await rows.worker();
      // Read here: the write may have waited for another one.
      const at = now();
      if (last.holder !== holder && isHeld(last, at)) return null;
      if (last.heartbeatAt !== null && at - last.heartbeatAt > GAP_MS) {
        await rows.addGap({ from: last.heartbeatAt, to: at });
      }
      if (last.holder !== holder) term += 1;
      await rows.setWorker(holder, at);
      return at;
    });
  return {
    async hold() {
      heldAt = await beat();
      return heldAt !== null;
    },
    asLeader: (work) =>
      repository.write(async (rows) => {
        if (released || (await rows.worker()).holder !== holder)
          throw new LeaseLost('the lease is lost');
        return work(rows);
      }),
    release() {
      released = true;
      heldAt = null;
      return repository.write(async (rows) => {
        const last = await rows.worker();
        if (last.holder === holder) await rows.setWorker(null, last.heartbeatAt);
      });
    },
    term: () => term,
    // A clock that was set back does not tell the age.
    fresh: () => heldAt !== null && Math.abs(now() - heldAt) <= FRESH_MS,
  };
}
