// The store's own work, on the one server that has the lease: a tick every 10 s, on what the packs
// said last.
import { Outage } from '../db/database';
import { oneLine } from '../oneLine';
import { LeaseLost, TICK_MS, type Lease } from './lease';
import type { Fault } from './packs';
import type { Reads, Seen } from './reads';

/** One tick in three reads the packs. */
const TICKS_PER_READ = 3;
/** How long `stop` waits for the tick under way, then for the lease, ms. */
const LAST_TICK_MS = 3000;
const RELEASE_MS = 2000;

/**
 * `lastTick`: when the last one ended, ms. `fault`: why the account of the packs cannot be used. A
 * server without the lease has none: it asks the packs nothing, and would keep an old one for ever.
 */
export type WorkerState = { leader: boolean; lastTick: number | null; fault: Fault | null };

export type Worker = {
  start(): void;
  state(): WorkerState;
  /**
   * Ticks now, as after a write that made a step due, or once more after the tick under way, whose
   * steps may have read the store before that write. It does nothing without the lease.
   */
  wake(): void;
  /** Starts nothing more, waits 3 s at most for the tick under way, gives the lease back: 5 s in all. */
  stop(): Promise<void>;
};

/** A step of the tick. `seen` is the last round, null when it failed. */
export type WorkerStep = (seen: Seen | null) => Promise<void>;

type Deps = {
  lease: Lease;
  reads: Reads;
  steps: readonly WorkerStep[];
  fault(): Fault | null;
  /** The time of day, ms. */
  now(): number;
  /** Runs `run` once, later, unless what it gives is called. */
  after(ms: number, run: () => void): () => void;
  log(line: string): void;
};

export function createWorker(deps: Deps): Worker {
  const { lease, reads, steps, fault, now, after, log } = deps;
  let leader = false;
  let lastTick: number | null = null;
  let stopped = false;
  let cancelNext = () => {};
  let holding = Promise.resolve();
  /** The tick under way, null when there is none. */
  let ticking: Promise<void> | null = null;
  /** Whether `wake` was called since that tick began. */
  let woken = false;
  let seen: Seen | null = null;
  /** The ticks before the next read. */
  let untilRead = 0;
  /** What each part of the work failed with, the last time it ran. */
  const failures = new Map<unknown, string>();

  /** Runs a part of the work, `part` naming it. A failure has one line, until it works again. */
  async function run(part: unknown, work: () => Promise<void>): Promise<void> {
    try {
      await work();
      failures.delete(part);
    } catch (error) {
      if (error instanceof LeaseLost) throw error;
      // The repository has logged an outage.
      const line = error instanceof Outage ? '' : `the worker failed: ${oneLine(error)}`;
      if (line !== '' && failures.get(part) !== line && !stopped) log(line);
      failures.set(part, line);
    }
  }

  async function read(): Promise<void> {
    seen = null;
    seen = await reads.read();
  }

  async function tick(): Promise<void> {
    woken = false;
    if (untilRead <= 0) {
      untilRead = TICKS_PER_READ;
      await run(read, read);
    }
    try {
      for (const step of steps) {
        if (stopped) return;
        await run(step, () => step(seen));
      }
      lastTick = now();
    } catch {
      // Another server has the lease: nothing of this tick may be written any more.
      leader = false;
    }
  }

  /** Starts a tick, unless one is under way. */
  function startTick(): void {
    ticking ??= tick().finally(() => {
      ticking = null;
      if (woken && leader && !stopped) startTick();
    });
  }

  async function hold(): Promise<void> {
    const had = leader;
    let held = false;
    await run(lease, async () => {
      held = await lease.hold();
    });
    leader = held;
    if (stopped || !leader) return;
    untilRead -= 1;
    // What was seen before another server had the lease is too old.
    if (!had) untilRead = 0;
    // A slow pack holds up the tick, never the lease.
    startTick();
  }

  function beat(): void {
    holding = hold().finally(() => {
      if (!stopped) cancelNext = after(TICK_MS, beat);
    });
  }

  /** Waits for `work`, for so long at most, whether it works or fails. */
  const atMost = (ms: number, work: Promise<unknown>) =>
    new Promise<void>((resolve) => {
      const cancel = after(ms, resolve);
      const end = () => {
        cancel();
        resolve();
      };
      work.then(end, end);
    });

  const leads = () => leader && !stopped;

  return {
    start: beat,
    state: () => ({ leader: leads(), lastTick, fault: leads() ? fault() : null }),
    wake() {
      if (!leader || stopped) return;
      woken = true;
      startTick();
    },
    async stop() {
      stopped = true;
      cancelNext();
      await atMost(LAST_TICK_MS, Promise.all([holding, ticking]));
      // A failure is an outage, which the repository has logged: the lease then ends by its age.
      await atMost(RELEASE_MS, lease.release());
    },
  };
}
