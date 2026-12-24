import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import { holds, NO_PART } from '../data/normalize/parts';
import { browserClock } from './clock';
import { ReadError } from '../data/readError';
import { REFUSED_WAIT_MS } from './http';
import { createPoller, RETRY_MS, type Poller } from './poller';

const START = Date.parse('2026-12-23T10:00:00Z');
const PERIOD = 10_000;
const LONG = 600_000;
const HOUR = 3_600_000;

/** The site's time: the browser's, unless a test sets them apart. */
let siteNow = Date.now;

type Read = (signal: AbortSignal) => Promise<string>;
const down = (message = 'does not answer', waitMs?: number) =>
  Promise.reject(new ReadError('down', message, { waitMs }));
/** A read that takes `ms`, and fails as soon as its signal aborts. */
const slow =
  (ms: number): Read =>
  (signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve('slow'), ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason as Error);
      });
    });

function setup(first: Read, periodMs = PERIOD) {
  const read = vi.fn(first);
  const changed = vi.fn();
  const poller = createPoller({
    read,
    periodMs,
    clock: browserClock,
    now: () => siteNow(),
    changed,
  });
  return { read, changed, poller };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  siteNow = () => Date.now();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createPoller', () => {
  it('reads nothing before it starts, then at once and every period', async () => {
    const { poller, read, changed } = setup(() => Promise.resolve('a'));
    poller.refresh();
    await pass(PERIOD);
    expect(read).not.toHaveBeenCalled();
    expect(poller.part()).toBe(NO_PART);

    poller.start();
    poller.start();
    await pass(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(poller.part()).toEqual({ data: 'a', at: START + PERIOD, failure: null });
    await pass(PERIOD - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect(poller.part().at).toBe(START + 2 * PERIOD);
  });

  it('never doubles a slow read, and waits a period after its end', async () => {
    const { poller, read } = setup(slow(3 * PERIOD));
    poller.start();
    await pass(PERIOD);
    poller.refresh();
    await pass(2 * PERIOD);
    expect(read).toHaveBeenCalledTimes(1);
    expect(poller.part().data).toBe('slow');
    await pass(PERIOD - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('counts the failures in a row, since the last answer, which it keeps', async () => {
    const { poller, read, changed } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    read.mockImplementation(() => down('one'));
    await pass(PERIOD);
    expect(poller.part()).toEqual({
      data: 'a',
      at: START,
      failure: { kind: 'down', message: 'one', since: START, count: 1, refusedLogin: false },
    });
    read.mockImplementation(() => Promise.reject(new ReadError('unreadable', 'two')));
    await pass(PERIOD);
    expect(poller.part().failure).toEqual({
      kind: 'unreadable',
      message: 'two',
      since: START,
      count: 2,
      refusedLogin: false,
    });
    expect(changed).toHaveBeenCalledTimes(3);

    read.mockImplementation(() => Promise.resolve('b'));
    await pass(PERIOD);
    expect(poller.part()).toEqual({ data: 'b', at: START + 3 * PERIOD, failure: null });
    read.mockImplementation(() => down());
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ since: START + 3 * PERIOD, count: 1 });
  });

  it('starts a new row when a tool that answered goes silent, or the reverse', async () => {
    const { poller, read } = setup(() => Promise.reject(new ReadError('refused', 'no')));
    poller.start();
    await pass(LONG);
    expect(poller.part().failure!.count).toBeGreaterThan(50);
    read.mockImplementation(() => down());
    await pass(PERIOD);
    const silent = START + LONG + PERIOD;
    expect(poller.part().failure).toMatchObject({ kind: 'down', since: silent, count: 1 });
    read.mockImplementation(() => Promise.reject(new ReadError('rejected', 'wrong')));
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ since: silent + PERIOD, count: 1 });
    read.mockImplementation(() => Promise.reject(new ReadError('refused', 'no')));
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ since: silent + PERIOD, count: 2 });
  });

  it('counts the 404s apart: two in a row say that a pack is not there', async () => {
    const { poller, read } = setup(() => Promise.reject(new ReadError('refused', 'no')));
    const absent = () => Promise.reject(new ReadError('absent', 'nothing'));
    poller.start();
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'refused', count: 2 });
    read.mockImplementation(absent);
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'absent', count: 1 });
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'absent', count: 2 });
    read.mockImplementation(() => down());
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'down', count: 1 });
    read.mockImplementation(absent);
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'absent', count: 1 });
  });

  it('says that a login was refused', async () => {
    const { poller, read } = setup(() =>
      Promise.reject(new ReadError('down', 'no', { refusedLogin: true }))
    );
    poller.start();
    await pass(0);
    expect(poller.part().failure).toMatchObject({ kind: 'down', refusedLogin: true });
    read.mockImplementation(() => down());
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'down', refusedLogin: false, count: 2 });
  });

  it('dates a silence from its question when the last answer is long before it', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'), LONG);
    const late: Read = () =>
      new Promise((_, reject) => {
        setTimeout(() => reject(new ReadError('down', 'late')), 30_000);
      });
    read.mockImplementationOnce(late);
    // No answer yet: since the first question.
    poller.start();
    await pass(30_000);
    expect(poller.part().failure).toMatchObject({ since: START });
    await pass(RETRY_MS);
    expect(poller.part().failure).toBeNull();
    // The next question leaves ten minutes after the answer.
    read.mockImplementation(late);
    await pass(LONG + 30_000);
    expect(poller.part().failure).toMatchObject({ since: START + 30_000 + RETRY_MS + LONG });
  });

  it('starts a new row after a time when nobody asked', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    read.mockImplementation(() => down());
    await pass(PERIOD);
    poller.stop();
    await pass(2 * HOUR);
    poller.start();
    await pass(0);
    const back = START + PERIOD + 2 * HOUR;
    expect(poller.part().failure).toMatchObject({ since: back, count: 1 });
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ since: back, count: 2 });
  });

  it('dates a row that held anew after such a time, and it still holds', async () => {
    const { poller } = setup(() => down());
    poller.start();
    await pass(PERIOD);
    expect(holds(poller.part().failure)).toBe(true);
    poller.stop();
    await pass(2 * HOUR);
    poller.start();
    await pass(0);
    expect(poller.part().failure).toMatchObject({ since: START + PERIOD + 2 * HOUR });
    expect(holds(poller.part().failure)).toBe(true);
  });

  it.each([
    ['after an answer', 1],
    ['in a row of failures', 2],
  ])('dates a silence from its end when the machine slept on the question, %s', async (_, nth) => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    read.mockImplementation(() => down());
    await pass((nth - 1) * PERIOD);
    let fail = () => {};
    read.mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new ReadError('down', 'late'));
        })
    );
    await pass(PERIOD);
    vi.setSystemTime(Date.now() + 2 * HOUR);
    fail();
    await pass(0);
    expect(poller.part().failure).toMatchObject({
      since: START + nth * PERIOD + 2 * HOUR,
      count: 1,
    });
  });

  it('goes on with a row when a hidden tab slows its timers to one a minute', async () => {
    const { poller, read } = setup(() => down());
    poller.start();
    await pass(0);
    // The next read is due 10 s later, leaves at the minute, and its time limit ends at another.
    read.mockImplementation(
      () =>
        new Promise((_, reject) => {
          setTimeout(() => reject(new ReadError('down', 'late')), 60_000);
        })
    );
    vi.setSystemTime(START + 50_000);
    await pass(PERIOD + 60_000);
    expect(poller.part().failure).toMatchObject({ since: START, count: 2 });
  });

  it('dates a silence right when a clock is corrected while the question is out', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    read.mockImplementation(
      () =>
        new Promise((_, reject) => {
          setTimeout(() => reject(new ReadError('down', 'late')), 30_000);
        })
    );
    poller.start();
    siteNow = () => Date.now() + 3_600_000;
    await pass(30_000);
    expect(poller.part().failure).toMatchObject({ since: START + 3_600_000 });
  });

  it('never dates a silence in the future, though the time went back since the answer', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    siteNow = () => Date.now() - 3_600_000;
    read.mockImplementation(() => down());
    await pass(PERIOD);
    expect(poller.part().failure).toMatchObject({ since: START + PERIOD - 3_600_000 });
  });

  it("dates its answers and failures by the site's time, whose corrections move no wait", async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    siteNow = () => Date.now() + 300_000;
    poller.start();
    await pass(0);
    expect(poller.part().at).toBe(START + 300_000);
    read.mockImplementation(() => down('no', REFUSED_WAIT_MS));
    await pass(PERIOD);
    expect(poller.part().failure?.since).toBe(START + 300_000);
    // An answer of BBUI corrects the site's time by an hour while the read is left alone.
    siteNow = () => Date.now() + 3_900_000;
    poller.refresh();
    await pass(REFUSED_WAIT_MS - 1);
    poller.refresh();
    expect(read).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('asks again 30 s after a failure when its period is longer, and a period after an answer', async () => {
    const { poller, read } = setup(() => down(), LONG);
    poller.start();
    await pass(RETRY_MS - 1);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockImplementation(() => Promise.resolve('a'));
    await pass(1);
    expect(read).toHaveBeenCalledTimes(2);
    await pass(LONG - 1);
    expect(read).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('asks again a period after a failure when that is less than 30 s', async () => {
    const { poller, read } = setup(() => down());
    poller.start();
    await pass(PERIOD);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the wait of the failure', PERIOD, REFUSED_WAIT_MS],
    ['the whole period when it is longer', 2 * LONG, 2 * LONG],
  ])('leaves a costly read alone for %s, refresh and restart included', async (_, period, wait) => {
    const { poller, read } = setup(() => down('no', REFUSED_WAIT_MS), period);
    poller.start();
    await pass(wait / 2);
    poller.refresh();
    poller.stop();
    poller.start();
    await pass(wait / 2 - 1);
    poller.refresh();
    expect(read).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('counts for two a failure with a long wait: no second try comes soon to confirm it', async () => {
    const { poller, read } = setup(() => down('no', REFUSED_WAIT_MS));
    poller.start();
    await pass(0);
    expect(poller.part().failure).toMatchObject({ message: 'no', count: 2 });
    expect(holds(poller.part().failure)).toBe(true);
    read.mockImplementation(() => down());
    await pass(REFUSED_WAIT_MS);
    expect(poller.part().failure).toMatchObject({ count: 3 });
  });

  it.each([
    ['a refresh', () => {}],
    ['a restart', (poller: Poller<string>) => (poller.stop(), poller.start())],
  ])('holds a costly read no longer than its wait when the clock goes back, %s', async (_, act) => {
    const { poller, read } = setup(() => down('no', REFUSED_WAIT_MS));
    poller.start();
    await pass(0);
    read.mockImplementation(() => Promise.resolve('a'));
    vi.setSystemTime(START - 3_600_000);
    act(poller);
    await pass(REFUSED_WAIT_MS - 1);
    // Stopped and started again, it goes on with the wait and does not begin it anew.
    act(poller);
    expect(read).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(2);
    poller.refresh();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('reads at once on refresh, and counts the period again from there', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(PERIOD / 2);
    poller.refresh();
    await pass(PERIOD - 1);
    expect(read).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('stops during a read with no failure, keeps its part, and reads at once when it restarts', async () => {
    const { poller, read, changed } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    read.mockImplementation(slow(5_000));
    await pass(PERIOD);
    const kept = poller.part();
    poller.stop();
    expect(read.mock.calls[1]![0].aborted).toBe(true);
    await pass(10 * PERIOD);
    expect(poller.part()).toBe(kept);
    expect(kept).toEqual({ data: 'a', at: START, failure: null });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    poller.start();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('takes nothing from a read that ends after a stop, not even beside the next one', async () => {
    const ends: ((answer: string) => void)[] = [];
    const { poller, changed } = setup(() => new Promise((resolve) => ends.push(resolve)));
    poller.start();
    poller.stop();
    poller.start();
    ends[0]!('old');
    await pass(0);
    expect(poller.part()).toBe(NO_PART);
    expect(vi.getTimerCount()).toBe(0);
    ends[1]!('new');
    await pass(0);
    expect(poller.part().data).toBe('new');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('stops for good when the login is refused, with no failure', async () => {
    const { poller, read, changed } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    const kept = poller.part();
    read.mockImplementation(() => Promise.reject(new LoginRefused('no')));
    await pass(PERIOD);
    poller.refresh();
    poller.stop();
    poller.start();
    await pass(LONG);
    expect(read).toHaveBeenCalledTimes(2);
    expect(poller.part()).toBe(kept);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('says a fault of its own code in the console, and goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fault = new TypeError('x is undefined');
    const { poller, read } = setup(() => Promise.reject(fault));
    poller.start();
    await pass(0);
    expect(error).toHaveBeenCalledWith(fault);
    expect(poller.part().failure).toMatchObject({
      kind: 'unreadable',
      message: 'BBUI failed to read the answer.',
    });
    await pass(PERIOD);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
