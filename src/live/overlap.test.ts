import { describe, expect, it } from 'vitest';
import { LOG_QUERY_LIMIT } from '../data/logQuery';
import { createOverlap } from './overlap';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const AT = Date.parse('2026-12-28T10:00:00Z');
/** A line written `ms` after AT. */
const line = (id: string, ms: number) => ({ id, ts: AT + ms });
const lines = (n: number, from: number) =>
  Array.from({ length: n }, (_, i) => line(`${from + i}`, from + i));

/** An overlap that begins at AT, on a clock that `pass` moves. */
function setup(options?: Parameters<typeof createOverlap>[1]) {
  let now = AT;
  const overlap = createOverlap({ now: () => now }, options);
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
    const { overlap, pass, round } = setup({ reachMs: DAY });
    round([]);
    pass(30 * SECOND);
    expect(overlap.round().since()).toBe('40s');
    expect(setup({ reachMs: DAY }).overlap.round().since()).toBe('86400s');
  });

  it('takes in the lines as late as it is told', () => {
    const { pass, round, overlap } = setup({ lateMs: 5 * MINUTE });
    round([line('new', 0)]);
    pass(30 * SECOND);
    expect(overlap.round().since()).toBe('330s');
    expect(round([line('late', -4 * MINUTE), line('new', 0)]).added).toEqual(['late']);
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

describe('after a silence', () => {
  /** Answers every 5 s, for as long as told; how far back each question went, in seconds. */
  function answered(site: ReturnType<typeof setup>, ms: number, tripMs = 0) {
    const sinces: number[] = [];
    for (let passed = 0; passed < ms; passed += 5 * SECOND + tripMs) {
      site.pass(5 * SECOND);
      const round = site.overlap.round();
      sinces.push(parseInt(round.since()));
      site.pass(tripMs);
      round.end([[]]);
    }
    return sinces;
  }
  /** Rounds that get no answer, every 30 s. */
  function silent({ overlap, pass }: ReturnType<typeof setup>, ms: number) {
    for (let passed = 0; passed < ms; passed += 30 * SECOND) {
      pass(30 * SECOND);
      overlap.round().since();
    }
  }

  it('goes back to before it for 5 min 30, then no longer', () => {
    const site = setup();
    answered(site, MINUTE);
    silent(site, 2 * MINUTE);
    const sinces = answered(site, HOUR);
    // The first answer comes 125 s after the last one, and holds for 66 more.
    expect(sinces[0]).toBe(135);
    expect(sinces[66]).toBe(135 + 330);
    expect(sinces.slice(67)).toEqual(Array(sinces.length - 67).fill(15));
  });

  it('gives a line that comes late once, as old as the silence', () => {
    const site = setup();
    site.round([line('a', 0)]);
    silent(site, 2 * MINUTE);
    const b = line('b', 2 * MINUTE);
    expect(site.round([line('a', 0), b]).added).toEqual(['b']);
    site.pass(5 * MINUTE);
    const late = line('late', 20 * SECOND);
    const c = line('c', 7 * MINUTE);
    expect(site.round([line('a', 0), late, b, c]).added).toEqual(['late', 'c']);
    site.pass(5 * SECOND);
    expect(site.round([line('a', 0), late, b, c]).added).toEqual([]);
  });

  it('starts the 5 min 30 again at a second one, from the same place', () => {
    const site = setup();
    answered(site, MINUTE);
    silent(site, 2 * MINUTE);
    answered(site, 5 * MINUTE);
    silent(site, MINUTE);
    const sinces = answered(site, HOUR);
    expect(sinces[0]).toBe(2 * 60 + 5 * 60 + 60 + 5 + 10);
    expect(sinces[66]).toBe(sinces[0]! + 330);
    expect(sinces[67]).toBe(15);
  });

  it('goes back an hour and a half at most when it never lasts', () => {
    const site = setup();
    let most = 0;
    for (let i = 0; i < 8 * 60; i++) {
      silent(site, 30 * SECOND);
      most = Math.max(most, ...answered(site, 30 * SECOND));
    }
    expect(most).toBeGreaterThan(10 * 60);
    expect(most).toBeLessThan(90 * 60);
    expect(answered(site, HOUR).at(-1)).toBe(15);
  });

  it('is the same after an answer that took more than 5 s, and never goes back further', () => {
    const quick = setup();
    expect(new Set(answered(quick, HOUR, 5 * SECOND))).toEqual(new Set([15, 20]));
    const once = setup();
    answered(once, 6 * SECOND, 6 * SECOND);
    const sinces = answered(once, HOUR);
    expect(sinces[1]).toBeGreaterThan(20);
    expect(sinces.at(-1)).toBe(15);
    // A Loki that is always slow.
    expect(Math.max(...answered(setup(), 8 * HOUR, 6 * SECOND))).toBeLessThan(6 * 60);
  });

  it('is the same after a slow answer to the first question of a round', () => {
    const { overlap, pass } = setup();
    pass(MINUTE);
    const round = overlap.round();
    round.since();
    pass(6 * SECOND);
    round.since();
    round.end([[], []]);
    expect(overlap.round().since()).toBe('76s');
  });

  it('does not count the wait for its turn', () => {
    const { overlap, pass } = setup();
    pass(MINUTE);
    const round = overlap.round();
    pass(20 * SECOND);
    round.since();
    round.end([[]]);
    pass(5 * MINUTE);
    // From the start of that round, not from before.
    expect(overlap.round().since()).toBe('330s');
  });

  it('is over once the clock was set back, which says that there may be more', () => {
    const site = setup();
    answered(site, MINUTE);
    silent(site, MINUTE);
    answered(site, 5 * SECOND);
    site.pass(-HOUR);
    const back = site.overlap.round();
    back.since();
    expect(back.end([[]]).more).toBe(true);
    expect(new Set(answered(site, HOUR + 5 * MINUTE))).toEqual(new Set([15]));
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
