import { describe, expect, it } from 'vitest';
import { LOG_QUERY_LIMIT } from '../data/logQuery';
import { createOverlap } from './overlap';

const SECOND = 1_000;
const DAY = 24 * 3_600 * SECOND;
const AT = Date.parse('2026-12-28T10:00:00Z');
/** A line written `ms` after AT. */
const line = (id: string, ms: number) => ({ id, ts: AT + ms });
const lines = (n: number, from: number) =>
  Array.from({ length: n }, (_, i) => line(`${from + i}`, from + i));

/** An overlap that begins at AT, on a clock that `pass` moves. */
function setup(reachMs?: number) {
  let now = AT;
  const overlap = createOverlap({ now: () => now }, reachMs);
  const pass = (ms: number) => (now += ms);
  /** One round of one question, answered at once; the ids that are new, and `more`. */
  function round(answer: { id: string; ts: number }[]) {
    const { added, more } = overlap.round().end([answer]);
    return { added: [...added], more };
  }
  return { overlap, pass, round };
}

describe('how far back a question goes', () => {
  it('is 10 s before the last answered round began, its own wait included', () => {
    const { overlap, pass } = setup();
    pass(5 * SECOND);
    const first = overlap.round();
    pass(2 * SECOND);
    expect(first.since()).toBe('17s');
    pass(4 * SECOND);
    first.end([[]]);
    pass(5 * SECOND);
    expect(overlap.round().since()).toBe('21s');
    // That one had no answer.
    pass(60 * SECOND);
    expect(overlap.round().since()).toBe('81s');
  });

  it('is what it is told for the first round alone', () => {
    const { overlap, pass, round } = setup(DAY);
    expect(overlap.round().since()).toBe('86400s');
    round([]);
    pass(30 * SECOND);
    expect(overlap.round().since()).toBe('40s');
  });

  it('is 10 s at least when the clock was set back', () => {
    const { overlap, pass } = setup();
    pass(-DAY);
    expect(overlap.round().since()).toBe('10s');
  });

  it('says that there may be more when the clock was set back since the last answer', () => {
    const { overlap, pass, round } = setup();
    round([]);
    pass(-SECOND);
    const back = overlap.round();
    back.since();
    expect(back.end([[]]).more).toBe(true);
    const next = overlap.round();
    next.since();
    expect(next.end([[]]).more).toBe(false);
  });

  it('is 30 days at most, and then says that there are more', () => {
    const { overlap, pass } = setup();
    pass(30 * DAY - 10 * SECOND);
    const whole = overlap.round();
    expect(whole.since()).toBe('2592000s');
    pass(SECOND);
    const cut = overlap.round();
    expect(cut.since()).toBe('2592000s');
    expect(whole.end([[]]).more).toBe(false);
    expect(cut.end([[]]).more).toBe(true);
  });
});

describe('the new lines', () => {
  it('are those not given yet, one that comes late included', () => {
    const { round } = setup();
    expect(round([line('a', 0), line('c', 9_000)]).added).toEqual(['a', 'c']);
    const next = [line('a', 0), line('b', 1_000), line('c', 9_000), line('d', 9_500)];
    expect(round(next).added).toEqual(['b', 'd']);
    expect(round(next).added).toEqual([]);
  });

  it('are none of those from before what the round had to read', () => {
    const { round } = setup();
    round([line('a', 0)]);
    round([line('b', 60_000)]);
    // The clock was set forward: the window is longer than the time that passed.
    expect(round([line('a', 0), line('b', 60_000), line('c', 61_000)]).added).toEqual(['c']);
  });

  it('left some out when an answer is full and has none given before', () => {
    const { round } = setup();
    expect(round(lines(LOG_QUERY_LIMIT - 1, 0)).more).toBe(false);
    expect(round(lines(LOG_QUERY_LIMIT, 5_000)).more).toBe(true);
    expect(round(lines(LOG_QUERY_LIMIT, 5_999))).toMatchObject({ more: false });
    expect(round(lines(LOG_QUERY_LIMIT, 6_999))).toMatchObject({ more: true });
  });

  it('left some out when one answer of the round did', () => {
    const { overlap, round } = setup();
    round([line('a', 0)]);
    const full = lines(LOG_QUERY_LIMIT, 1);
    expect(overlap.round().end([[line('a', 0)], full]).more).toBe(true);
    expect(overlap.round().end([[line('a', 0)], full]).more).toBe(false);
  });
});

/** The same numbers each time, from 0 to 1. */
function numbers(seed: number) {
  let state = seed;
  return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
}

describe('hours of rounds that wait, fail and stop for a time', () => {
  type Written = { id: string; ts: number; comesAt: number; part: number };

  /**
   * Two questions a round, to a Loki whose clock is an hour behind. `write` gives the lines of each
   * second. Every line that Loki had for a round is given by the end of it, or the round says more.
   */
  function play(seed: number, write: (random: () => number) => { late: number }[]) {
    const random = numbers(seed);
    let now = AT;
    const overlap = createOverlap({ now: () => now });
    let kept: Written[] = [];
    let mores = 0;
    const given = new Set<string>();
    const pass = (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        now += SECOND;
        for (const { late } of write(random)) {
          const ts = now - DAY / 24 - Math.floor(random() * SECOND);
          const id = `${kept.length}/${now}`;
          kept.push({ id, ts, comesAt: now + late, part: random() < 0.5 ? 0 : 1 });
        }
      }
    };
    const answerOf = (part: number, since: string) => {
      const from = now - DAY / 24 - parseInt(since) * SECOND;
      return kept
        .filter((l) => l.part === part && l.comesAt <= now && l.ts >= from)
        .sort((x, y) => x.ts - y.ts)
        .slice(-LOG_QUERY_LIMIT);
    };
    for (let i = 0; i < 150; i++) {
      pass(random() < 0.05 ? 600 : 5);
      const round = overlap.round();
      const had: Written[] = [];
      const answers = [0, 1].map((part) => {
        if (random() < 0.2) pass(Math.floor(random() * 35));
        had.push(...kept.filter((l) => l.part === part && l.comesAt <= now));
        return answerOf(part, round.since());
      });
      if (random() < 0.2) continue;
      const { added, more } = round.end(answers);
      expect([...added].filter((id) => given.has(id))).toEqual([]);
      for (const id of added) given.add(id);
      const missed = had.filter((l) => !given.has(l.id));
      if (more) mores += 1;
      else expect(missed).toEqual([]);
      // What was said to be left out is not looked for again.
      const lost = new Set(missed.map((l) => l.id));
      kept = kept.filter((l) => !lost.has(l.id) && l.ts > now - DAY / 24 - DAY / 12);
    }
    return { given: given.size, mores };
  }

  it.each([1, 2, 3])('lose and double no line, those 8 s late included (%i)', (seed) => {
    const { given, mores } = play(seed, (random) =>
      random() < 0.3 ? [{ late: Math.floor(random() * 8 * SECOND) }] : []
    );
    expect(given).toBeGreaterThan(300);
    expect(mores).toBe(0);
  });

  it.each([1, 2, 3])('double none of the bursts, and say when they leave some out (%i)', (seed) => {
    const { mores } = play(seed, (random) =>
      random() < 0.02 ? Array.from({ length: 1_500 }, () => ({ late: 0 })) : []
    );
    expect(mores).toBeGreaterThan(0);
  });
});
