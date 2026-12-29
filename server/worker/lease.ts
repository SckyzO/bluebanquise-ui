import type { Reads, Repository, Writes } from '../db/repository';

/** How often the worker renews its lease, ms. */
export const TICK_MS = 10_000;
/** The age at which a heartbeat no longer keeps the lease from another server, ms. */
const LEASE_MS = 60_000;
/** The longest time between two heartbeats that is not written as a gap, ms. */
const GAP_MS = 30_000;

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
  return {
    hold: () =>
      repository.write(async (rows) => {
        if (released) return false;
        const last = await rows.worker();
        // Read here: the write may have waited for another one.
        const at = now();
        if (last.heartbeatAt !== null) {
          const age = at - last.heartbeatAt;
          // A heartbeat far in the future is from before a clock was set back.
          const alive = age < LEASE_MS && age >= -LEASE_MS;
          if (last.holder !== null && last.holder !== holder && alive) return false;
          if (age > GAP_MS) await rows.addGap({ from: last.heartbeatAt, to: at });
        }
        if (last.holder !== holder) term += 1;
        await rows.setWorker(holder, at);
        return true;
      }),
    asLeader: (work) =>
      repository.write(async (rows) => {
        if (released || (await rows.worker()).holder !== holder)
          throw new LeaseLost('the lease is lost');
        return work(rows);
      }),
    release() {
      released = true;
      return repository.write(async (rows) => {
        const last = await rows.worker();
        if (last.holder === holder) await rows.setWorker(null, last.heartbeatAt);
      });
    },
    term: () => term,
  };
}
