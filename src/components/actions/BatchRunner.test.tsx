import { act, fireEvent, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ActionJob } from '../../data/model';
import { fold } from '../../data/nodeset';
import { createWorld, DEFAULT_SEED } from '../../sim/world';
import { SENT_AT, dialogSource, jobOf, stubAct } from './fixtures/dialog';
import { batchesOf, racksOf, type PowerChangeKey } from './guards';
import { NOT_SENT_ROLE, NOT_SENT_STOPPED, useBatches, type SentAction } from './useBatches';
import { useNodeAction } from './useNodeAction';

const S = 1000;
const MIN = 60 * S;
/** The pack takes 16 nodes at a time, 1.3 s each. */
const jobOf16 = (nodes: number) => Math.ceil(nodes / 16) * 1300;

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers({ now: SENT_AT });
  // A hidden tab: the browser runs the timers of the page once a minute, on the minute.
  hidden = false;
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms = 0) => {
    const at = Date.now() - SENT_AT + ms;
    return real(fn, hidden ? Math.ceil(at / MIN) * MIN - (Date.now() - SENT_AT) : ms);
  }) as typeof setTimeout);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The time goes by, a second at a time: the page draws what it learns in each. */
const play = (ms: number) => {
  for (let left = ms; left > 0; left -= S) act(() => vi.advanceTimersByTime(Math.min(S, left)));
};
/** The toast of a power change waits for its result to open, and is drawn on a timer of its own. */
const settle = () => act(() => vi.advanceTimersByTime(2));
const comeIntoView = () => {
  hidden = false;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  settle();
};
/** The laptop sleeps: the clock goes on, no timer runs. It wakes with the tab in view. */
const sleep = (ms: number) => {
  act(() => void vi.setSystemTime(Date.now() + ms));
  comeIntoView();
};

const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);

/**
 * The runner in front of a pack whose job on `n` nodes ends `took(n)` ms after its call, or never
 * for null. It says so in the snapshot at the page's next read, with the time it ended at.
 */
function mount(took: (nodes: number) => number | null = () => 5 * S, world = createWorld(SENT_AT)) {
  const packs = stubAct();
  const { source, publish, recordAction, wrap } = dialogSource(packs, CAN_ALL, world);
  const calls: { at: number; hosts: string[] }[] = [];
  let jobs: ActionJob[] = [];
  let refused: (hosts: string[]) => boolean = () => false;
  vi.mocked(packs.power).mockImplementation((hosts) => {
    if (refused(hosts)) throw new Error('Already in a running job');
    const started = Date.now();
    const id = `j-${calls.length + 1}`;
    calls.push({ at: started - SENT_AT, hosts });
    const pack = { pack: 'operation', action: 'power reset', started } as const;
    jobs = [jobOf(id, hosts, {}, pack), ...jobs];
    publish(jobs);
    const ms = took(hosts.length);
    if (ms !== null) {
      setTimeout(() => {
        const results = Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: 'reset' }]));
        const ended = jobOf(id, hosts, results, { ...pack, ended: started + ms });
        jobs = jobs.map((job) => (job.id === id ? ended : job));
        publish(jobs);
      }, ms);
    }
    return id;
  });
  let role: Role = 'admin';
  const { result, rerender, unmount } = renderHook(
    () => ({ send: useNodeAction(), batches: useBatches() }),
    {
      wrapper: ({ children }: { children: ReactNode }) => wrap(children, role),
    }
  );
  return {
    source,
    recordAction,
    unmount,
    /** When each request went, in ms since the first, and its nodes. */
    calls,
    // To the hundredth: `settle` moves the clock by 2 ms.
    times: () => calls.map((c) => Math.round(c.at / 10) / 100),
    sizes: () => calls.map((c) => c.hosts.length),
    nodes: () => calls.flatMap((c) => c.hosts),
    refuse: (when: (hosts: string[]) => boolean) => void (refused = when),
    setRole: (next: Role) => {
      role = next;
      rerender();
    },
    send(key: PowerChangeKey, hosts: string[]): SentAction {
      let sent: SentAction | null = null;
      act(() => void (sent = result.current.send(key, hosts, 'cooling check')));
      settle();
      return sent!;
    },
    now: (id: string) => result.current.batches.get(id)!,
    /** Opens the result of an action, and gives back what closes it. */
    open(id: string) {
      let close = () => {};
      act(() => void (close = result.current.batches.open(id)));
      return () => act(() => close());
    },
    counts: (job: string) => result.current.batches.counts(job),
    expected: (key: PowerChangeKey, hosts: string[]) =>
      batchesOf(key, hosts, racksOf(source.getSnapshot().hosts)),
  };
}

const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  settle();
};

describe('one job at a time', () => {
  it('a batch goes 10 s after the one before', () => {
    const { send, calls, times, expected } = mount();
    send('powerReset', names(300));
    play(MIN);
    expect(times()).toEqual([0, 10, 20, 30, 40, 50]);
    expect(calls.map((c) => c.hosts)).toEqual(expected('powerReset', names(300)));
  });

  it('a job of 25 s: the next batch goes when it ends, alone, and the ones after move', () => {
    let n = 0;
    const { send, now, times, sizes } = mount(() => (++n === 1 ? 25 * S : 5 * S));
    const { id } = send('powerOn', names(200));
    play(24 * S);
    expect(times()).toEqual([0]);
    play(MIN);
    expect(times()).toEqual([0, 25, 35, 45]);
    expect(sizes()).toEqual([50, 50, 50, 50]);
    expect(now(id).batches!.every((b) => b.job !== null)).toBe(true);
  });

  it('a job that never ends holds the next batch for a minute', () => {
    let n = 0;
    const { send, times } = mount(() => (++n === 1 ? null : 5 * S));
    send('powerReset', names(150));
    play(3 * MIN);
    expect(times()).toEqual([0, 60, 70]);
  });

  it('a part goes as soon as the one before has ended, or after 4 minutes', () => {
    let n = 0;
    const { send, times, sizes } = mount(() => (++n === 1 ? 13 * S : null));
    send('powerOff', names(420));
    play(6 * MIN);
    expect(times()).toEqual([0, 13, 253]);
    expect(sizes()).toEqual([200, 200, 20]);
  });

  it('a clock set back counts as no time gone', () => {
    const { send, sizes } = mount();
    send('powerReset', names(150));
    play(6 * S);
    act(() => void vi.setSystemTime(SENT_AT - 60 * MIN));
    play(5 * S);
    expect(sizes()).toEqual([50]);
    play(20 * S);
    expect(sizes()).toEqual([50, 50, 50]);
  });
});

describe('a hidden tab', () => {
  it('sends as many nodes as one in view, in one request a wake', () => {
    // The nodes of a set large enough for more than five minutes.
    const sentAfter5 = (inView: boolean) => {
      hidden = !inView;
      const mounted = mount(jobOf16, createWorld(SENT_AT, DEFAULT_SEED, 'large'));
      const first = mounted.source.getSnapshot().hosts.slice(0, 3000);
      mounted.send(
        'powerReset',
        first.map((h) => h.name)
      );
      play(5 * MIN);
      mounted.unmount();
      return mounted;
    };
    const seen = sentAfter5(true);
    vi.setSystemTime(SENT_AT);
    const unseen = sentAfter5(false);
    expect(unseen.times()).toEqual([0, 60, 120, 180, 240, 300]);
    expect(new Set(unseen.nodes()).size).toBe(unseen.nodes().length);
    expect(seen.nodes().length).toBe(1550);
    expect(Math.abs(seen.nodes().length - unseen.nodes().length)).toBeLessThanOrEqual(300);
  }, 30_000);

  it('the batches that go together make one job, which each of them says', () => {
    hidden = true;
    const { send, now, calls, expected } = mount();
    const { id } = send('powerReset', names(200));
    play(MIN);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.hosts).toEqual(expected('powerReset', names(200)).slice(1).flat());
    expect(now(id).jobs).toEqual(['j-1', 'j-2']);
    expect(now(id).batches!.map((b) => b.job)).toEqual(['j-1', 'j-2', 'j-2', 'j-2']);
  });

  it('10,000 nodes: a wake sends 3 batches at least, within 1000 characters, and never asks', () => {
    hidden = true;
    const { send, source, calls, sizes } = mount(
      jobOf16,
      createWorld(SENT_AT, DEFAULT_SEED, 'large')
    );
    send(
      'powerReset',
      source.getSnapshot().hosts.map((h) => h.name)
    );
    play(20 * MIN);
    expect(calls).toHaveLength(21);
    expect(Math.min(...sizes().slice(1))).toBeGreaterThanOrEqual(150);
    for (const { hosts } of calls) expect(fold(hosts).length).toBeLessThanOrEqual(1000);
    expect(screen.queryByText(/were not sent/)).toBeNull();
  }, 30_000);

  it('back in view after a group on slow BMCs, one batch goes at a time again', () => {
    // Two minutes for the 300 nodes sent together, 5 s for a batch.
    const { send, sizes, calls } = mount((nodes) => (nodes > 50 ? 2 * MIN : 5 * S));
    hidden = true;
    send('powerReset', names(800));
    play(121 * S);
    expect(sizes()).toEqual([50, 300]);
    comeIntoView();
    play(5 * MIN);
    // Each later one waits its 10 s.
    expect(sizes().slice(2)).toEqual(Array.from({ length: 9 }, () => 50));
    const at = calls.map((c) => c.at);
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(2 * MIN);
  });

  it('a power off sends one part a wake, and never asks', () => {
    hidden = true;
    const { send, times, sizes } = mount(() => 20 * S);
    send('powerOff', names(420));
    play(8 * MIN);
    expect(times()).toEqual([0, 60, 120]);
    expect(sizes()).toEqual([200, 200, 20]);
    expect(screen.queryByText(/were not sent/)).toBeNull();
  });

  it('back in view, what is due goes at once', () => {
    const { send, times, sizes } = mount();
    send('powerReset', names(300));
    play(4 * S);
    // The timer of the next batch, set once the first job has ended, waits for the minute.
    hidden = true;
    play(31 * S);
    expect(times()).toEqual([0]);
    comeIntoView();
    expect(times()).toEqual([0, 35]);
    expect(sizes()).toEqual([50, 150]);
  });

  it('a request of several batches refused: they go one by one, and only a refused one stays', () => {
    hidden = true;
    const { send, now, sizes, times, refuse, recordAction } = mount();
    const { id } = send('powerReset', names(250));
    const bad = now(id).batches![2]!.hosts[0]!;
    refuse((hosts) => hosts.includes(bad));
    play(MIN);
    hidden = false;
    // Refused together, the first of them goes alone at once.
    expect(sizes()).toEqual([50, 50]);
    play(3 * MIN);
    expect(sizes()).toEqual([50, 50, 50, 50]);
    expect(new Set(times()).size).toBe(4);
    expect(now(id).batches!.map((b) => b.refused)).toEqual([
      null,
      null,
      'Already in a running job',
      null,
      null,
    ]);
    expect(recordAction.mock.calls.map(([entry]) => entry.action)).toEqual([
      'Power reset',
      'Power reset not sent',
    ]);
  });
});

describe('a long sleep', () => {
  const asleep = (ms: number) => {
    const mounted = mount();
    const { id } = mounted.send('powerReset', names(400));
    play(6 * S);
    // The next batch was due 4 s later.
    sleep(4 * S + ms);
    return { ...mounted, id };
  };

  it('4 minutes late: one minute of the pace goes', () => {
    const { sizes } = asleep(4 * MIN);
    expect(sizes()).toEqual([50, 300]);
    play(10 * S);
    expect(sizes()).toEqual([50, 300, 50]);
  });

  it('more than 5 minutes late: nothing goes, and the page asks', () => {
    const { sizes, now, id } = asleep(5 * MIN + S);
    play(10 * MIN);
    expect(sizes()).toEqual([50]);
    expect(screen.getByText('350 nodes were not sent.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop the rest' })).toBeNull();
    expect(now(id).asking).toBe(true);
  });

  it('Send them: one batch, then the next 10 s later', () => {
    const { sizes, now, id } = asleep(8 * 60 * MIN);
    press('Send them');
    expect(sizes()).toEqual([50, 50]);
    expect(now(id).asking).toBe(false);
    play(9 * S);
    expect(sizes()).toEqual([50, 50]);
    play(S);
    expect(sizes()).toEqual([50, 50, 50]);
    // The toast is drawn a moment later.
    play(S);
    expect(screen.getByText('Power reset: 150 of 400 nodes sent')).toBeInTheDocument();
  });

  it('says "1 node was not sent." of one', () => {
    const { send } = mount();
    send('powerReset', names(51));
    play(6 * S);
    sleep(8 * MIN);
    expect(screen.getByText('1 node was not sent.')).toBeInTheDocument();
  });

  it('Send them goes through the role gate', () => {
    const { sizes, setRole, now, id, recordAction } = asleep(6 * MIN);
    setRole('operator');
    press('Send them');
    expect(sizes()).toEqual([50]);
    expect(
      now(id)
        .batches!.slice(1)
        .every((b) => b.refused === NOT_SENT_ROLE)
    ).toBe(true);
    expect(recordAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'Power reset not sent', text: 'the role changed' }),
      'jdoe'
    );
  });

  it('Leave them: nothing more goes, and the journal says so', () => {
    const { sizes, now, id, recordAction } = asleep(6 * MIN);
    press('Leave them');
    play(10 * MIN);
    expect(sizes()).toEqual([50]);
    expect(now(id)).toMatchObject({ asking: false });
    expect(now(id).batches![1]!.refused).toBe(NOT_SENT_STOPPED);
    expect(recordAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'Power reset not sent', text: 'stopped' }),
      'jdoe'
    );
  });
});

describe('stop the rest', () => {
  it('after batch 3 of 8: nothing more goes, and the nodes left say why', () => {
    const { send, sizes, now, recordAction, expected } = mount();
    const { id } = send('powerReset', names(400));
    play(25 * S);
    expect(screen.getByText('Power reset: 150 of 400 nodes sent')).toBeInTheDocument();
    press('Stop the rest');
    play(5 * MIN);
    expect(sizes()).toEqual([50, 50, 50]);
    expect(NOT_SENT_STOPPED).toBe('Not sent: you stopped the rest.');
    expect(now(id).batches!.map((b) => b.refused)).toEqual([
      ...Array.from({ length: 3 }, () => null),
      ...Array.from({ length: 5 }, () => NOT_SENT_STOPPED),
    ]);
    expect(recordAction).toHaveBeenLastCalledWith(
      {
        hosts: expected('powerReset', names(400)).slice(3).flat(),
        action: 'Power reset not sent',
        text: 'stopped',
      },
      'jdoe'
    );
    expect(screen.queryByText(/nodes sent/)).toBeNull();
  });

  it('pressed just before a batch is due, that batch does not go', () => {
    const { send, sizes } = mount();
    send('powerReset', names(400));
    play(19 * S);
    act(() => vi.advanceTimersByTime(990));
    press('Stop the rest');
    play(MIN);
    expect(sizes()).toEqual([50, 50]);
  });

  it('pressed on a page too busy to answer before the batch is due, that batch does not go', () => {
    const { send, sizes } = mount();
    send('powerReset', names(400));
    play(19 * S);
    // The page is busy for 2 s: the clock goes on, and the press runs before the late timer.
    vi.setSystemTime(Date.now() + 2 * S);
    press('Stop the rest');
    play(MIN);
    expect(sizes()).toEqual([50, 50]);
  });

  it('a second press, while the toast leaves, does nothing more', () => {
    const { send, recordAction } = mount();
    send('powerReset', names(150));
    const button = screen.getByRole('button', { name: 'Stop the rest' });
    fireEvent.click(button);
    fireEvent.click(button);
    // The action's own entry, then the one of what was not sent.
    expect(recordAction).toHaveBeenCalledTimes(2);
  });

  it('pressed as the last batch goes, it writes nothing', () => {
    const { send, recordAction } = mount();
    send('powerReset', names(100));
    const button = screen.getByRole('button', { name: 'Stop the rest' });
    act(() => vi.advanceTimersByTime(10 * S));
    fireEvent.click(button);
    expect(recordAction).toHaveBeenCalledTimes(1);
  });

  it('reached with the keyboard, its toast leaves the focus on the page', () => {
    const { send } = mount();
    const heading = document.createElement('h1');
    document.body.append(heading);
    onTestFinished(() => heading.remove());
    send('powerReset', names(150));
    // Tab goes to the toast itself, then to its button.
    const button = screen.getByRole('button', { name: 'Stop the rest' });
    act(() => button.closest('li')!.focus());
    act(() => button.focus());
    press('Stop the rest');
    play(3 * S);
    expect(heading).toHaveFocus();
  });

  it('that goes by itself while its button has the focus leaves it on the page', () => {
    const { send } = mount();
    const heading = document.createElement('h1');
    document.body.append(heading);
    onTestFinished(() => heading.remove());
    send('powerReset', names(100));
    act(() => screen.getByRole('button', { name: 'Stop the rest' }).focus());
    play(12 * S);
    expect(heading).toHaveFocus();
  });

  it('two power changes at once: both toasts are open, each with its button', () => {
    const { send } = mount();
    send('powerReset', names(150));
    send('powerOn', names(300).slice(150));
    play(S);
    const toasts = screen.getAllByRole('button', { name: 'Stop the rest' });
    expect(toasts.map((b) => b.closest('li')!.dataset.expanded)).toEqual(['true', 'true']);
  });

  it('the toast goes with the last batch', () => {
    const { send } = mount();
    send('powerOn', names(100));
    expect(screen.getByText('Power on: 50 of 100 nodes sent')).toBeInTheDocument();
    // It leaves, then goes.
    play(12 * S);
    expect(screen.queryByText(/nodes sent/)).toBeNull();
  });

  it('waits while the result of the action is open, which says the same', () => {
    const { send, open } = mount();
    const { id } = send('powerReset', names(300));
    const other = open('another');
    settle();
    expect(screen.getByText('Power reset: 50 of 300 nodes sent')).toBeInTheDocument();
    other();
    const close = open(id);
    play(12 * S);
    expect(screen.queryByText(/nodes sent/)).toBeNull();
    close();
    settle();
    expect(screen.getByText('Power reset: 100 of 300 nodes sent')).toBeInTheDocument();
    // The question of a long sleep waits the same way.
    const again = open(id);
    play(S);
    sleep(8 * MIN);
    expect(screen.queryByText(/were not sent/)).toBeNull();
    again();
    settle();
    expect(screen.getByText('200 nodes were not sent.')).toBeInTheDocument();
  });

  it('a result that opens, closes and opens at once, as StrictMode does, shows no toast', () => {
    const { send, open } = mount();
    const { id } = send('powerReset', names(300));
    const close = open(id);
    play(3 * S);
    close();
    open(id);
    play(3 * S);
    expect(screen.queryByText(/nodes sent/)).toBeNull();
  });

  it('a result closed once every batch has gone brings no toast back', () => {
    const { send, open } = mount();
    const close = open(send('powerOn', names(100)).id);
    play(12 * S);
    close();
    settle();
    expect(screen.queryByText(/nodes sent/)).toBeNull();
  });

  it('counts its jobs while batches are left, then no more', () => {
    const { send, counts, now } = mount();
    const { id } = send('powerReset', names(150));
    play(11 * S);
    const jobs = now(id).jobs;
    expect(jobs).toHaveLength(2);
    expect(jobs.map(counts)).toEqual([true, true]);
    expect(counts('another-job')).toBe(false);
    play(10 * S);
    expect(now(id).jobs.map(counts)).toEqual([false, false, false]);
  });

  it('counts no job once the rest is stopped', () => {
    const { send, counts } = mount();
    const { id } = send('powerReset', names(150));
    expect(counts(id)).toBe(true);
    press('Stop the rest');
    expect(counts(id)).toBe(false);
  });

  it('a power off says the time that is left, once a part has ended', () => {
    const { send, source } = mount(() => 40 * S);
    send(
      'powerOff',
      source.getSnapshot().hosts.map((h) => h.name)
    );
    expect(screen.getByText('Power off: 200 of 488 nodes sent')).toBeInTheDocument();
    play(41 * S);
    // Two parts of 40 s are not over: the one that runs, and the last.
    expect(
      screen.getByText('Power off: 400 of 488 nodes sent, about 1 minute left')
    ).toBeInTheDocument();
  });
});
