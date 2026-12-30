import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Outage } from '../db/database';
import { LeaseLost, type Lease } from './lease';
import type { Seen } from './reads';
import { createWorker, type WorkerStep } from './worker';

const START = Date.UTC(2026, 11, 29, 20);

/** A worker on the fake timers of the test, with a lease, reads and steps to play with. */
function setup(steps?: WorkerStep[]) {
  const site = {
    held: true as boolean | Error,
    lines: [] as string[],
    seen: [] as (Seen | null)[],
    read: async () => ({ startedAt: Date.now() }) as Seen,
  };
  const lease = {
    hold: vi.fn(async () => {
      if (site.held instanceof Error) throw site.held;
      return site.held;
    }),
    asLeader: vi.fn(),
    release: vi.fn(async () => {}),
    term: () => 1,
    fresh: () => true,
  };
  const read = vi.fn(() => site.read());
  const worker = createWorker({
    lease: lease as Lease,
    reads: { read, errors: () => new Map(), pack: () => 'there', slurmAnsweredAt: () => null },
    steps: steps ?? [async (seen) => void site.seen.push(seen)],
    fault: () => FAULT,
    now: () => Date.now(),
    after(ms, run) {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    log: (line) => void site.lines.push(line),
  });
  return { site, lease, read, worker };
}

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
const FAULT = { why: 'why', since: START };
const never = () => new Promise<never>(() => {});

describe('createWorker', () => {
  beforeEach(() => void vi.useFakeTimers({ now: START }));
  afterEach(() => void vi.useRealTimers());

  it('ticks every 10 s, and reads every third time', async () => {
    const { site, lease, read, worker } = setup();
    expect(worker.state()).toEqual({ leader: false, lastTick: null, fault: null });
    worker.start();
    await seconds(0);
    expect(worker.state()).toEqual({ leader: true, lastTick: START, fault: FAULT });
    expect([lease.hold, read].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    await seconds(20);
    expect([lease.hold, read].map((f) => f.mock.calls.length)).toEqual([3, 1]);
    await seconds(10);
    expect([lease.hold, read].map((f) => f.mock.calls.length)).toEqual([4, 2]);
    // Each tick has the last round.
    expect(site.seen.map((seen) => seen!.startedAt - START)).toEqual([0, 0, 0, 30_000]);
    expect(worker.state().lastTick).toBe(START + 30_000);
    await worker.stop();
  });

  it('a round of more than 30 s does not overlap another', async () => {
    const { site, read, worker } = setup();
    let under = 0;
    let most = 0;
    site.read = async () => {
      under += 1;
      most = Math.max(most, under);
      const startedAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 45_000));
      under -= 1;
      return { startedAt } as Seen;
    };
    worker.start();
    await seconds(44);
    expect(read).toHaveBeenCalledTimes(1);
    expect(worker.state().lastTick).toBeNull();
    // It was due at 30 s: it leaves with the first tick that is free.
    await seconds(6);
    expect(read).toHaveBeenCalledTimes(2);
    await seconds(200);
    expect(most).toBe(1);
    const stopping = worker.stop();
    await seconds(3);
    await stopping;
  });

  it('a round of more than 30 s does not hold up the lease', async () => {
    const { site, lease, worker } = setup();
    site.read = never;
    worker.start();
    await seconds(60);
    expect(lease.hold).toHaveBeenCalledTimes(7);
    expect(worker.state()).toMatchObject({ leader: true, lastTick: null });
    const stopping = worker.stop();
    await seconds(3);
    await stopping;
  });

  it('without the lease, reads nothing and goes on asking for it', async () => {
    const { site, lease, read, worker } = setup();
    site.held = false;
    worker.start();
    await seconds(30);
    expect(lease.hold).toHaveBeenCalledTimes(4);
    expect(read).not.toHaveBeenCalled();
    expect(worker.state()).toMatchObject({ leader: false, lastTick: null });
    site.held = true;
    await seconds(10);
    expect(read).toHaveBeenCalledTimes(1);
    expect(worker.state().fault).toEqual(FAULT);
    // Taken again, it starts from what the packs say now.
    site.held = false;
    await seconds(10);
    // It no longer asks them: what it last heard says nothing of now.
    expect(worker.state().fault).toBeNull();
    site.held = true;
    await seconds(10);
    expect(read).toHaveBeenCalledTimes(2);
    expect(site.lines).toEqual([]);
    await worker.stop();
  });

  it('a lease lost at a write ends the tick', async () => {
    const later = vi.fn(async () => {});
    const lost = async () => {
      throw new LeaseLost('the lease is lost');
    };
    const { site, worker } = setup([lost, later]);
    worker.start();
    await seconds(0);
    expect(later).not.toHaveBeenCalled();
    expect(worker.state()).toMatchObject({ leader: false, lastTick: null });
    expect(site.lines).toEqual([]);
    await worker.stop();
  });

  it('a step that throws has one line, and the others still run', async () => {
    let error: Error | null = new Error('no\nway');
    const later = vi.fn(async () => {});
    const { site, worker } = setup([
      async () => {
        if (error) throw error;
      },
      later,
    ]);
    worker.start();
    await seconds(20);
    expect(later).toHaveBeenCalledTimes(3);
    expect(site.lines).toEqual(['the worker failed: Error: no way']);
    // The repository has logged an outage.
    error = new Outage('gone');
    await seconds(10);
    error = null;
    await seconds(10);
    error = new Error('no\nway');
    await seconds(10);
    expect(site.lines).toEqual(Array(2).fill('the worker failed: Error: no way'));
    await worker.stop();
  });

  it('a round that throws gives the steps nothing, and is tried again', async () => {
    const { site, read, worker } = setup();
    site.read = async () => {
      throw new TypeError('no labels');
    };
    worker.start();
    await seconds(30);
    expect(read).toHaveBeenCalledTimes(2);
    expect(site.seen).toEqual([null, null, null, null]);
    expect(site.lines).toEqual(['the worker failed: TypeError: no labels']);
    await worker.stop();
  });

  it('does nothing while the database does not answer, and comes back with it', async () => {
    const { site, read, worker } = setup();
    site.held = new Outage('gone');
    worker.start();
    await seconds(20);
    expect(read).not.toHaveBeenCalled();
    expect(worker.state().leader).toBe(false);
    expect(site.lines).toEqual([]);
    site.held = true;
    await seconds(10);
    expect(read).toHaveBeenCalledTimes(1);
    await worker.stop();
  });

  it('woken, it ticks at once on the round it has', async () => {
    const { site, lease, read, worker } = setup();
    worker.start();
    await seconds(4);
    worker.wake();
    await seconds(0);
    expect(site.seen.map((seen) => seen?.startedAt)).toEqual([START, START]);
    expect(worker.state().lastTick).toBe(START + 4000);
    expect([lease.hold, read].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    // The beat goes on as it was.
    await seconds(6);
    expect(lease.hold).toHaveBeenCalledTimes(2);
    expect(site.seen).toHaveLength(3);
    await worker.stop();
  });

  it('woken during a tick, it ticks once more after it, and never two at once', async () => {
    let end = () => {};
    const step = vi.fn(() => new Promise<void>((resolve) => (end = resolve)));
    const { worker } = setup([step]);
    worker.start();
    await seconds(0);
    // What woke it may have come after the step read the plans.
    worker.wake();
    worker.wake();
    await seconds(0);
    expect(step).toHaveBeenCalledTimes(1);
    end();
    await seconds(0);
    expect(step).toHaveBeenCalledTimes(2);
    end();
    await seconds(0);
    expect(step).toHaveBeenCalledTimes(2);
    await worker.stop();
  });

  it('woken without the lease or once stopped, it does nothing', async () => {
    const { site, worker } = setup();
    worker.wake();
    site.held = false;
    worker.start();
    await seconds(1);
    worker.wake();
    await seconds(1);
    expect(site.seen).toEqual([]);
    site.held = true;
    await seconds(10);
    expect(site.seen).toHaveLength(1);
    await worker.stop();
    worker.wake();
    await seconds(1);
    expect(site.seen).toHaveLength(1);
  });

  it('woken during a tick that loses the lease or is the last one, it ticks no more', async () => {
    for (const isLost of [true, false]) {
      let end = () => {};
      const step = vi.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            end = isLost ? () => reject(new LeaseLost('lost')) : resolve;
          })
      );
      const { worker } = setup([step]);
      worker.start();
      await seconds(0);
      worker.wake();
      const stopping = isLost ? null : worker.stop();
      end();
      await seconds(0);
      expect(step).toHaveBeenCalledTimes(1);
      await (stopping ?? worker.stop());
    }
  });

  it('gives the lease back when it stops, and does nothing more', async () => {
    const { lease, worker } = setup();
    worker.start();
    await seconds(0);
    await worker.stop();
    expect(lease.release).toHaveBeenCalledTimes(1);
    expect(worker.state().leader).toBe(false);
    await seconds(60);
    expect(lease.hold).toHaveBeenCalledTimes(1);
  });

  it('waits 3 s at most for the call under way, and the steps do not follow', async () => {
    const { site, lease, worker } = setup();
    let answer = (_: Seen) => {};
    site.read = () => new Promise<Seen>((resolve) => (answer = resolve));
    worker.start();
    await seconds(5);
    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await seconds(2.9);
    expect([lease.release.mock.calls.length, stopped]).toEqual([0, false]);
    await seconds(0.1);
    await stopping;
    expect(lease.release).toHaveBeenCalledTimes(1);
    answer({ startedAt: START } as Seen);
    await seconds(0);
    expect(site.seen).toEqual([]);
  });

  it('stops in 5 s when the database does not answer either', async () => {
    const { site, lease, worker } = setup();
    site.read = never;
    lease.release.mockImplementation(never);
    worker.start();
    await seconds(5);
    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await seconds(4.9);
    expect(stopped).toBe(false);
    await seconds(0.1);
    await stopping;
  });

  it('stops though the lease cannot be given back', async () => {
    const { lease, worker } = setup();
    lease.release.mockRejectedValue(new Outage('gone'));
    worker.start();
    await seconds(0);
    await worker.stop();
  });

  it('a round that throws after a good one gives the steps nothing', async () => {
    const { site, worker } = setup();
    worker.start();
    await seconds(20);
    site.read = async () => {
      throw new TypeError('no labels');
    };
    await seconds(10);
    expect(site.seen.map((seen) => seen === null)).toEqual([false, false, false, true]);
    await worker.stop();
  });

  it('a step that fails again after it worked has its line again', async () => {
    let error: Error | null = new Error('no');
    const { site, worker } = setup([
      async () => {
        if (error) throw error;
      },
    ]);
    worker.start();
    await seconds(0);
    error = null;
    await seconds(10);
    error = new Error('no');
    await seconds(10);
    expect(site.lines).toEqual(Array(2).fill('the worker failed: Error: no'));
    await worker.stop();
  });

  it('stopped while it asks for the lease, it reads nothing and asks no more', async () => {
    const { lease, read, worker } = setup();
    let hold = (_: boolean) => {};
    lease.hold.mockImplementationOnce(() => new Promise((resolve) => (hold = resolve)));
    worker.start();
    const stopping = worker.stop();
    hold(true);
    await seconds(60);
    await stopping;
    expect(read).not.toHaveBeenCalled();
    expect(lease.hold).toHaveBeenCalledTimes(1);
  });
});
