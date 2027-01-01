import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBbuiWatch } from './bbui';
import type { Clock } from './clock';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** The site's time is an hour ahead of the browser's clock. */
const AHEAD = 60 * MINUTE;

let at = 0;
const clock: Clock = { now: () => at, every: () => () => {}, after: () => () => {} };
const setup = () => {
  const watch = createBbuiWatch({ clock, now: () => at + AHEAD });
  /** A question that leaves at `from` and fails at `to`, in seconds. */
  const fail = (from: number, to = from, isError: boolean | null = false) => {
    at = to * SECOND;
    watch.failed(from * SECOND, isError);
  };
  const answer = (when: number) => {
    at = when * SECOND;
    watch.answered();
  };
  return { ...watch, fail, answer };
};
const siteTime = (seconds: number) => seconds * SECOND + AHEAD;

beforeEach(() => {
  at = 0;
});

describe('BBUI itself', () => {
  it('is not said to be silent for the questions of one moment', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10);
    fail(10);
    fail(15);
    fail(19.9);
    expect(outage()).toBeNull();
  });

  it('is silent once nothing has answered for 10 s since the first question that failed', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10);
    fail(20);
    expect(outage()).toEqual({ since: siteTime(0), failedAt: siteTime(20), onlyErrors: false });
    fail(30);
    expect(outage()).toEqual({ since: siteTime(0), failedAt: siteTime(30), onlyErrors: false });
  });

  it('is silent at the first question that gets nothing in 35 s', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10, 45);
    expect(outage()).toMatchObject({ since: siteTime(0) });
  });

  it('is well again at its first answer, and is judged anew after it', () => {
    const { outage, answer, fail } = setup();
    fail(0);
    fail(10);
    expect(outage()).not.toBeNull();
    answer(12);
    expect(outage()).toBeNull();
    fail(20);
    expect(outage()).toBeNull();
    fail(30);
    expect(outage()).toMatchObject({ since: siteTime(12) });
  });

  it('is not silent for a question that left before its last answer', () => {
    const { outage, answer, fail } = setup();
    answer(34);
    fail(0, 35);
    expect(outage()).toBeNull();
    // Nor does that one begin a silence.
    fail(45);
    expect(outage()).toBeNull();
    fail(55);
    expect(outage()).toMatchObject({ since: siteTime(34) });
  });

  it('counts from the question when its last answer is old: nobody asked in between', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(60);
    fail(70);
    expect(outage()).toMatchObject({ since: siteTime(60) });
  });

  it('gives only errors as long as each question gets one', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10, 10, true);
    fail(20, 20, true);
    expect(outage()).toMatchObject({ onlyErrors: true });
    fail(30);
    expect(outage()).toMatchObject({ onlyErrors: false });
    fail(40, 40, true);
    expect(outage()).toMatchObject({ onlyErrors: false });
  });

  it('may be silent from the first question that fails, until it answers or is silent', () => {
    const { mayBeOut, outage, answer, fail } = setup();
    answer(0);
    expect(mayBeOut()).toBe(false);
    fail(5);
    expect(outage()).toBeNull();
    expect(mayBeOut()).toBe(true);
    answer(6);
    expect(mayBeOut()).toBe(false);
    fail(10);
    fail(20);
    expect(outage()).not.toBeNull();
    expect(mayBeOut()).toBe(false);
  });

  it('gives only errors though some questions do not say what they got', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10, 10, null);
    fail(20, 20, null);
    expect(outage()).toMatchObject({ onlyErrors: false });
    fail(21, 21, true);
    fail(22, 22, null);
    expect(outage()).toMatchObject({ onlyErrors: true });
  });

  it('is not silent on waking, for a question that failed before the sleep', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10);
    fail(3600);
    expect(outage()).toBeNull();
    fail(3610);
    expect(outage()).toMatchObject({ since: siteTime(3600) });
  });

  it('is not silent for the time that the machine slept on a question', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10, 3600);
    expect(outage()).toBeNull();
  });

  it('stays silent after a sleep, and counts from there', () => {
    const { outage, answer, fail } = setup();
    answer(0);
    fail(10);
    fail(20);
    fail(3600);
    expect(outage()).toMatchObject({ since: siteTime(3600), failedAt: siteTime(3600) });
  });

  it('says that it is back once, and only after a silence', () => {
    const { onReturn, answer, fail } = setup();
    const back = vi.fn();
    onReturn(back);
    answer(0);
    fail(10);
    answer(15);
    expect(back).not.toHaveBeenCalled();
    fail(20);
    fail(30);
    answer(31);
    answer(32);
    expect(back).toHaveBeenCalledOnce();
  });
});
