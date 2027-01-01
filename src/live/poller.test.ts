import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import summarySlurm from '../data/fixtures/summary-slurm.json';
import { fromWire } from '../data/normalize';
import { holds, NO_PART, NO_PARTS } from '../data/normalize/parts';
import { outagesOf } from '../data/outages';
import { isInstalled } from '../data/packs';
import { ReadError } from '../data/readError';
import type { SummaryV1 } from '../data/wire';
import { browserClock } from './clock';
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
    ['shorter', PERIOD],
    ['longer', 2 * LONG],
  ])('leaves a costly read alone for its wait when its period is %s', async (_, period) => {
    const wait = REFUSED_WAIT_MS;
    const { poller, read } = setup(() => down('no', wait), period);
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

  it('dates the silence of the tool itself apart, once BBUI was the one to fail', async () => {
    const lost = () => Promise.reject(new ReadError('down', 'BBUI is lost', { ofBbui: true }));
    const { read, poller } = setup(() => Promise.resolve('a'));
    const failure = () => poller.part().failure;
    poller.start();
    await pass(0);
    read.mockImplementation(() => down());
    await pass(2 * PERIOD);
    expect(failure()).not.toHaveProperty('toolSince');
    read.mockImplementation(lost);
    await pass(10 * PERIOD);
    expect(failure()).toMatchObject({ since: START, count: 12, toolSince: null });
    // Silent before and after: its own outage goes on.
    read.mockImplementation(() => down());
    await pass(PERIOD);
    expect(failure()).toMatchObject({ toolSince: START });
    expect(failure()).not.toHaveProperty('unsure');
    // After a longer time, nobody knows of the tool in between: from its first silence since.
    read.mockImplementation(lost);
    await pass(20 * PERIOD);
    read.mockImplementation(() => down());
    await pass(PERIOD);
    const first = Date.now();
    expect(failure()).toMatchObject({ toolSince: null, unsure: true });
    await pass(3 * PERIOD);
    expect(failure()).toMatchObject({ since: START, count: 37, toolSince: first });
    expect(failure()).not.toHaveProperty('unsure');
    // A refusal is an answer of the tool, and so is an answer.
    read.mockImplementation(() => Promise.reject(new ReadError('refused', 'No')));
    await pass(PERIOD);
    expect(failure()).not.toHaveProperty('toolSince');
    read.mockImplementation(lost);
    await pass(PERIOD);
    read.mockImplementation(() => Promise.resolve('b'));
    await pass(PERIOD);
    read.mockImplementation(() => down());
    await pass(2 * PERIOD);
    expect(failure()).not.toHaveProperty('toolSince');
  });

  it('is not sure of a tool that BBUI failed for, once it is back, until the tool is asked', async () => {
    const lost = () => Promise.reject(new ReadError('down', 'BBUI is lost', { ofBbui: true }));
    const { read, poller } = setup(lost);
    const failure = () => poller.part().failure;
    poller.doubt();
    expect(poller.part()).toBe(NO_PART);
    poller.start();
    await pass(2 * PERIOD);
    expect(failure()).not.toHaveProperty('unsure');
    expect(poller.isLost()).toBe(true);
    poller.doubt();
    expect(failure()).toMatchObject({ count: 3, unsure: true });
    expect(poller.isLost()).toBe(false);
    // BBUI fails once more: one failure says nothing yet, whatever came before.
    await pass(PERIOD);
    expect(failure()).toMatchObject({ count: 1, unsure: true });
    // Twice, for this one alone: that is known.
    await pass(PERIOD);
    expect(failure()).toMatchObject({ count: 2 });
    expect(failure()).not.toHaveProperty('unsure');
    // A silence of the tool is its own.
    read.mockImplementation(() => down());
    await pass(3 * PERIOD);
    poller.doubt();
    expect(failure()).not.toHaveProperty('unsure');
  });

  it('doubts of a tool until a read of it leaves, or answers', async () => {
    const lost = () => Promise.reject(new ReadError('down', 'BBUI is lost', { ofBbui: true }));
    const { read, poller } = setup(lost);
    const failure = () => poller.part().failure;
    poller.start();
    await pass(2 * PERIOD);
    poller.doubt();
    // Not sent, while another read of the pack has it left alone: nobody asked the tool.
    read.mockImplementationOnce(() =>
      Promise.reject(new ReadError('down', 'left alone', { waitMs: PERIOD, unasked: true }))
    );
    await pass(PERIOD);
    expect(failure()).toMatchObject({ unsure: true });
    await pass(PERIOD);
    expect(failure()).toMatchObject({ count: 1, unsure: true });
    poller.doubt();
    read.mockImplementationOnce(() => Promise.resolve('a'));
    await pass(PERIOD);
    expect(failure()).toBeNull();
    await pass(PERIOD);
    expect(failure()).toMatchObject({ count: 1, toolSince: null });
    expect(failure()).not.toHaveProperty('unsure');
  });

  it('says that a failure is an error of BBUI', async () => {
    const fault = { ofBbui: true, bbuiError: true };
    const { read, poller } = setup(() =>
      Promise.reject(new ReadError('unreadable', 'BBUI had an internal error', fault))
    );
    poller.start();
    await pass(0);
    expect(poller.part().failure).toMatchObject({ bbuiError: true });
    read.mockImplementation(() => down());
    await pass(PERIOD);
    expect(poller.part().failure).not.toHaveProperty('bbuiError');
  });

  it('asks again at once in place of the question under way, but not during a wait', async () => {
    const { read, poller } = setup(slow(HOUR));
    poller.retry();
    expect(read).not.toHaveBeenCalled();
    poller.start();
    await pass(PERIOD);
    read.mockImplementation(() => Promise.resolve('b'));
    poller.retry();
    expect(read.mock.calls[0]![0].aborted).toBe(true);
    await pass(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(poller.part()).toMatchObject({ data: 'b', failure: null });
    await pass(1);
    poller.retry();
    expect(read).toHaveBeenCalledTimes(3);
    read.mockImplementation(() => down('No login', REFUSED_WAIT_MS));
    await pass(PERIOD);
    poller.retry();
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('counts the silence of the tool itself only when it was asked', async () => {
    const lost = () => Promise.reject(new ReadError('down', 'BBUI is lost', { ofBbui: true }));
    const { read, poller } = setup(lost);
    const toolSince = () => poller.part().failure?.toolSince;
    const sleep = async () => {
      poller.stop();
      await pass(9 * HOUR);
      poller.start();
      await pass(0);
    };
    poller.start();
    await pass(PERIOD);
    // Not sent, while another read of the pack has it left alone.
    read.mockImplementation(() =>
      Promise.reject(new ReadError('down', 'left alone', { waitMs: PERIOD, unasked: true }))
    );
    await pass(3 * PERIOD);
    expect(toolSince()).toBeNull();
    // Once, then a night when nobody asked: the first after it is the first again.
    read.mockImplementation(() => down());
    await pass(PERIOD);
    await sleep();
    const back = Date.now();
    expect(toolSince()).toBeNull();
    await pass(PERIOD);
    expect(toolSince()).toBe(back);
    // One that held still does, from the return.
    await sleep();
    expect(toolSince()).toBe(Date.now());
  });

  it('tells a failure that holds by itself from one of reads that were not sent', async () => {
    const wait = () =>
      Promise.reject(new ReadError('down', 'left alone', { waitMs: PERIOD, unasked: true }));
    const { read, poller } = setup(wait);
    const unasked = () => {
      const { failure } = poller.part();
      expect(holds(failure)).toBe(true);
      return failure?.unasked === true;
    };
    poller.start();
    await pass(0);
    expect(unasked()).toBe(true);
    // One silence of its own is not enough, before a time when nobody asked or after it.
    read.mockImplementationOnce(() => down());
    await pass(PERIOD);
    expect(unasked()).toBe(true);
    poller.stop();
    await pass(HOUR);
    read.mockImplementationOnce(() => down());
    poller.start();
    await pass(0);
    expect(unasked()).toBe(true);
    // The second in a row is, and stays so while the others are not sent, and after such a time.
    read.mockImplementationOnce(() => down());
    await pass(PERIOD);
    expect(unasked()).toBe(false);
    await pass(PERIOD);
    expect(unasked()).toBe(false);
    poller.stop();
    await pass(HOUR);
    poller.start();
    await pass(0);
    expect(unasked()).toBe(false);
    // An answer ends it, and so does the pack that is dropped.
    read.mockImplementationOnce(() => Promise.resolve('a'));
    await pass(PERIOD);
    expect(poller.part().failure).toBeNull();
    await pass(PERIOD);
    expect(unasked()).toBe(true);
    read.mockImplementationOnce(() => Promise.reject(new ReadError('refused', 'no')));
    await pass(PERIOD);
    expect(unasked()).toBe(false);
    await pass(PERIOD);
    expect(unasked()).toBe(false);
    poller.forget();
    await pass(PERIOD);
    expect(unasked()).toBe(true);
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

  it('forgets what it read, and not its wait', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    read.mockImplementation(() => down('no', REFUSED_WAIT_MS));
    await pass(PERIOD);
    poller.stop();
    poller.forget();
    expect(poller.part()).toBe(NO_PART);
    poller.start();
    await pass(REFUSED_WAIT_MS - 1);
    expect(read).toHaveBeenCalledTimes(2);
    await pass(1);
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

  it('reads again at once, and drops the read in flight', async () => {
    const ends: ((answer: string) => void)[] = [];
    const { poller, read, changed } = setup(() => new Promise((resolve) => ends.push(resolve)));
    poller.start();
    const settled = vi.fn();
    void poller.reread().then(settled);
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls[0]![0].aborted).toBe(true);
    ends[0]!('old');
    await pass(0);
    expect(poller.part()).toBe(NO_PART);
    expect(settled).not.toHaveBeenCalled();
    ends[1]!('new');
    await pass(0);
    expect(poller.part().data).toBe('new');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('resolves two calls on the last read, and counts the period from its end', async () => {
    const { poller, read } = setup(slow(5_000));
    poller.start();
    await pass(5_000);
    const first = vi.fn();
    const second = vi.fn();
    void poller.reread().then(first);
    await pass(1_000);
    void poller.reread().then(second);
    await pass(4_999);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    await pass(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(3);
    await pass(PERIOD - 1);
    expect(read).toHaveBeenCalledTimes(3);
    await pass(1);
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('resolves a read again asked for from `changed` with its own read', async () => {
    const ends: ((answer: string) => void)[] = [];
    const { poller, changed } = setup(() => new Promise((resolve) => ends.push(resolve)));
    const settled = vi.fn();
    changed.mockImplementationOnce(() => void poller.reread().then(settled));
    poller.start();
    ends[0]!('old');
    await pass(0);
    expect(ends).toHaveLength(2);
    expect(settled).not.toHaveBeenCalled();
    ends[1]!('new');
    await pass(0);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(poller.part().data).toBe('new');
  });

  it('resolves a read again that fails, during a hold too', async () => {
    const { poller, read } = setup(() => down('no', REFUSED_WAIT_MS));
    poller.start();
    await pass(0);
    await poller.reread();
    expect(read).toHaveBeenCalledTimes(2);
    expect(poller.part().failure).toMatchObject({ message: 'no' });
  });

  it.each<[string, (poller: Poller<string>) => void]>([
    ['is stopped', (poller) => poller.stop()],
    ['has not started', () => {}],
  ])('resolves a read again at once when it %s, with nothing read', async (name, act) => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    if (name === 'is stopped') poller.start();
    act(poller);
    const asked = read.mock.calls.length;
    await poller.reread();
    expect(read).toHaveBeenCalledTimes(asked);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves a read again that a stop ends', async () => {
    const { poller } = setup(slow(5_000));
    poller.start();
    const given = poller.reread();
    poller.stop();
    await given;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves a read again whose login is refused, and every later one', async () => {
    const { poller, read } = setup(() => Promise.resolve('a'));
    poller.start();
    await pass(0);
    read.mockImplementation(() => Promise.reject(new LoginRefused('no')));
    await poller.reread();
    await poller.reread();
    expect(read).toHaveBeenCalledTimes(2);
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

describe("createPoller, for a pack's read", () => {
  const PACK_PERIOD = 30_000;
  const SUMMARY = summarySlurm as SummaryV1;
  const fails = {
    404: new ReadError('absent', 'Slurm answered HTTP 404.'),
    403: new ReadError('refused', 'Not for you.'),
    503: new ReadError('down', 'Slurm does not answer.'),
  };

  /**
   * Slurm's summary through its poller, `fromWire` and the banner. Each status is one read, and
   * each result what the screens have after it.
   */
  async function play(...statuses: (200 | keyof typeof fails)[]) {
    const seen: {
      tile: string;
      /** Whether a page that reads the summary's own state would call it old. */
      old: boolean;
      installed: boolean;
      banner: string | null;
      since?: number;
    }[] = [];
    const read = vi.fn<() => Promise<SummaryV1>>();
    for (const status of statuses) {
      if (status === 200) read.mockResolvedValueOnce(SUMMARY);
      else read.mockRejectedValueOnce(fails[status]);
    }
    const poller = createPoller({
      read,
      periodMs: PACK_PERIOD,
      clock: browserClock,
      now: Date.now,
      confirmAbsent: true,
      changed() {
        const summaries = { ...NO_PARTS.summaries, slurm: poller.part() };
        const refresh = { alertmanager: 1, prometheus: 1, loki: 1 };
        const s = fromWire({ ...NO_PARTS, summaries }, Date.now(), refresh);
        const { asOf, failure } = s.sources.slurm;
        const [outage] = outagesOf(s);
        seen.push({
          tile: failure?.kind ?? (asOf === 0 ? 'unknown' : 'ok'),
          old: holds(s.reads.slurmSummary.failure),
          installed: isInstalled(s.sources.slurm),
          banner: outage?.name ?? null,
          ...(outage && { since: outage.since! - START }),
        });
      },
    });
    poller.start();
    await pass((statuses.length - 1) * PACK_PERIOD);
    poller.stop();
    expect(seen).toHaveLength(statuses.length);
    return { seen, poller, read };
  }
  const OK = { tile: 'ok', old: false, installed: true, banner: null };
  const SILENT = { tile: 'down', old: true, installed: true, banner: 'Slurm', since: 0 };
  const GONE = { tile: 'absent', old: true, installed: false, banner: null };

  it('changes nothing at the first 404 after an answer, and drops the pack at the second', async () => {
    const { seen, poller } = await play(200, 404, 404);
    expect(seen).toEqual([OK, OK, GONE]);
    expect(poller.part().failure).toMatchObject({ kind: 'absent', count: 2, since: START });
  });

  it('says so at once of a pack that never answered', async () => {
    expect((await play(404)).seen).toEqual([GONE]);
    expect((await play(503, 503, 404)).seen.at(-1)).toEqual(GONE);
  });

  it('forgets a lone 404 at the next answer', async () => {
    expect((await play(200, 404, 200, 404, 200)).seen).toEqual([OK, OK, OK, OK, OK]);
  });

  it('keeps an outage through a lone 404, and goes on with it after', async () => {
    const { seen, poller } = await play(200, 503, 503, 404, 503);
    expect(seen).toEqual([OK, OK, SILENT, SILENT, SILENT]);
    expect(poller.part().failure).toMatchObject({ kind: 'down', count: 3, since: START });
  });

  it('shows an outage of 404 and 503 in turn', async () => {
    const { seen } = await play(200, 404, 503, 404, 503, 404, 503);
    expect(seen).toEqual([OK, OK, OK, OK, SILENT, SILENT, SILENT]);
  });

  it('keeps a refusal and the data through one 404, and drops both at the second', async () => {
    const { seen } = await play(200, 403, 404, 404);
    const refused = { ...SILENT, tile: 'refused' };
    expect(seen).toEqual([OK, refused, refused, GONE]);
    const kept = (await play(200, 403, 404)).poller.part();
    expect(kept.data).toBe(SUMMARY);
  });

  it('does not put together two 404s with a time between when nobody asked', async () => {
    const { poller, read } = await play(200, 404);
    await pass(2 * HOUR);
    read.mockRejectedValue(fails[404]);
    poller.start();
    await pass(0);
    expect(poller.part()).toMatchObject({ data: SUMMARY, failure: null });
    await pass(PACK_PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'absent', count: 2 });
    poller.stop();
  });

  it.each([
    ['one failure, which starts over', 1, null, 1],
    ['an outage, which still holds', 2, 2, 3],
  ])('dates %s, anew through a lone 404 after such a time', async (_, failures, kept, count) => {
    const { poller, read } = await play(200, ...Array<503>(failures).fill(503));
    await pass(2 * HOUR);
    const back = Date.now();
    read.mockRejectedValueOnce(fails[404]).mockRejectedValueOnce(fails[503]);
    poller.start();
    await pass(0);
    // The banner that is there would tell the two hours too.
    const { failure } = poller.part();
    if (kept === null) expect(failure).toBeNull();
    else expect(failure).toMatchObject({ kind: 'down', since: back, count: kept });
    await pass(PACK_PERIOD);
    expect(poller.part().failure).toMatchObject({ kind: 'down', since: back, count });
    poller.stop();
  });
});

it("shows the 404 of a read that is not a pack's at once, whatever came before", async () => {
  const { poller, read } = setup(() => Promise.resolve('a'));
  poller.start();
  await pass(0);
  read.mockImplementation(() => down());
  await pass(2 * PERIOD);
  read.mockImplementation(() => Promise.reject(new ReadError('absent', 'nothing')));
  await pass(PERIOD);
  expect(poller.part().failure).toMatchObject({ kind: 'absent' });
  expect(holds(poller.part().failure)).toBe(true);
});
