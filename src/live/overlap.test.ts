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
function setup() {
  let now = AT;
  const overlap = createOverlap({ now: () => now });
  const pass = (ms: number) => (now += ms);
  /** One round, a question for each answer, that takes `tripMs`: the ids that are new, and `more`. */
  function roundOf(answers: { id: string; ts: number }[][], tripMs = 0) {
    const round = overlap.round();
    for (const answer of answers) {
      round.since();
      pass(tripMs);
      round.answered(answer);
    }
    const { added, more } = round.end();
    return { added: [...added], more };
  }
  const round = (answer: { id: string; ts: number }[]) => roundOf([answer]);
  /** How far back a question that leaves now goes, in seconds. */
  const reach = () => parseInt(overlap.round().since());
  return { overlap, pass, round, roundOf, reach };
}

describe('how far back a question goes', () => {
  it('is 10 s before the last answered round began, its own wait included', () => {
    const { overlap, pass, reach } = setup();
    pass(5 * SECOND);
    const first = overlap.round();
    pass(2 * SECOND);
    expect(first.since()).toBe('17s');
    pass(4 * SECOND);
    first.answered([]);
    first.end();
    pass(5 * SECOND);
    expect(reach()).toBe(21);
    // That one was given up.
    pass(MINUTE);
    expect(reach()).toBe(81);
  });

  it('is 10 s at least when the clock was set back', () => {
    const { pass, reach } = setup();
    pass(-DAY);
    expect(reach()).toBe(10);
  });

  it('says that there may be more when the clock was set back since the last answer', () => {
    const { pass, round, reach } = setup();
    pass(DAY);
    round([]);
    pass(-HOUR);
    expect(round([]).more).toBe(true);
    pass(5 * SECOND);
    expect(reach()).toBe(15);
    expect(round([]).more).toBe(false);
  });

  it('follows on from a clock set back to before the call', () => {
    const { pass, round, reach } = setup();
    pass(-DAY);
    expect(round([]).more).toBe(true);
    pass(MINUTE);
    expect(reach()).toBe(70);
  });

  it('is 30 days at most, and then says that there are more', () => {
    const { overlap, pass } = setup();
    pass(30 * DAY - 10 * SECOND);
    const whole = overlap.round();
    expect(whole.since()).toBe('2592000s');
    pass(SECOND);
    const cut = overlap.round();
    expect(cut.since()).toBe('2592000s');
    expect(whole.end().more).toBe(false);
    expect(cut.end().more).toBe(true);
  });
});

describe('after a failure', () => {
  const WIDE = 15 * 60;
  /** Answers every 5 s, for as long as told; how far back each question went, in seconds. */
  function answered({ pass, roundOf, reach }: ReturnType<typeof setup>, ms: number, tripMs = 0) {
    const reaches: number[] = [];
    for (let passed = 0; passed < ms; passed += 5 * SECOND + tripMs) {
      pass(5 * SECOND);
      reaches.push(reach());
      roundOf([[]], tripMs);
    }
    return reaches;
  }
  /** Rounds that fail, every 30 s; how far back each went. */
  function failed({ overlap, pass, reach }: ReturnType<typeof setup>, times: number) {
    return Array.from({ length: times }, () => {
      pass(30 * SECOND);
      const reached = reach();
      overlap.failed();
      return reached;
    });
  }

  it('is 15 min and the length of the outage for the 5 min 30 that follow the next answer', () => {
    const site = setup();
    answered(site, HOUR);
    expect(failed(site, 4)).toEqual([40, 70, 100, 130]);
    const reaches = answered(site, HOUR);
    expect(reaches[0]).toBe(60);
    expect(new Set(reaches.slice(1, 66))).toEqual(new Set([WIDE + 125 + 5]));
    expect(new Set(reaches.slice(66))).toEqual(new Set([15]));
  });

  it('is an hour and 15 min at most, however long the outage', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 8 * 120);
    const reaches = answered(site, HOUR);
    expect(reaches[0]).toBe(60);
    expect(new Set(reaches.slice(1, 66))).toEqual(new Set([WIDE + 3_600 + 5]));
    expect(new Set(reaches.slice(66))).toEqual(new Set([15]));
  });

  it('takes the longer of two outages, the second in the time of the first', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 20);
    answered(site, 5 * MINUTE);
    failed(site, 3);
    // The time starts again.
    const reaches = answered(site, HOUR);
    expect(new Set(reaches.slice(1, 66))).toEqual(new Set([WIDE + 605 + 5]));
    expect(reaches[66]).toBe(15);
    failed(site, 2);
    expect(answered(site, 10 * SECOND)[1]).toBe(WIDE + 65 + 5);
  });

  it('does not start again when two rounds in a row fail in that time', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 8 * 120);
    answered(site, MINUTE);
    failed(site, 2);
    // A slow answer does not start it either.
    answered(site, 5 * SECOND, 6 * SECOND);
    const reaches = answered(site, HOUR);
    // 204 s are left of the 5 min 30: 55 s, 60 s and the 11 s of that answer have passed.
    expect(new Set(reaches.slice(1, 40))).toEqual(new Set([WIDE + 3_600 + 5]));
    expect(new Set(reaches.slice(40))).toEqual(new Set([15]));
  });

  it('starts again when one round fails in that time, and the next one is answered', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 2);
    answered(site, 4 * MINUTE);
    failed(site, 1);
    expect(new Set(answered(site, HOUR).slice(1, 66))).toEqual(new Set([WIDE + 65 + 5]));
  });

  it('does not start again when that time ends on a round that fails', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 8 * 120);
    answered(site, 5 * MINUTE);
    failed(site, 1);
    answered(site, 5 * SECOND, 6 * SECOND);
    expect(new Set(answered(site, HOUR).slice(1))).toEqual(new Set([15]));
  });

  it('takes the second one when it is longer, and lasts beyond the time of the first', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 2);
    answered(site, MINUTE);
    failed(site, 20);
    expect(answered(site, 10 * SECOND)[1]).toBe(WIDE + 605 + 5);
  });

  it('is a minute from four failures in a row on, until an answer, which says more', () => {
    const site = setup();
    answered(site, HOUR);
    expect(failed(site, 6)).toEqual([40, 70, 100, 130, 60, 60]);
    site.pass(30 * SECOND);
    expect(site.round([]).more).toBe(true);
    site.pass(5 * SECOND);
    expect(site.round([]).more).toBe(false);
  });

  it('is all the time since the call after four failures within that minute', () => {
    const site = setup();
    for (let i = 0; i < 4; i++) site.overlap.failed();
    site.pass(5 * SECOND);
    expect(site.reach()).toBe(15);
    expect(site.round([]).more).toBe(false);
  });

  it('gives once the lines of an outage of 25 min, the oldest too', () => {
    const site = setup();
    answered(site, HOUR);
    const before = line('before', HOUR - 14 * MINUTE);
    site.round([before]);
    failed(site, 50);
    const after = line('after', HOUR + 25 * MINUTE);
    expect(site.round([after]).added).toEqual(['after']);
    site.pass(5 * MINUTE);
    const first = line('first', HOUR + SECOND);
    for (const added of [['first'], []]) {
      expect(site.round([before, first, after]).added).toEqual(added);
      site.pass(5 * SECOND);
    }
  });

  it('gives a line that comes late once', () => {
    const site = setup();
    site.round([line('a', 0)]);
    failed(site, 4);
    const b = line('b', 2 * MINUTE);
    expect(site.round([line('a', 0), b]).added).toEqual(['b']);
    site.pass(5 * MINUTE);
    const late = line('late', 20 * SECOND);
    const c = line('c', 7 * MINUTE);
    expect(site.round([line('a', 0), late, b, c]).added).toEqual(['late', 'c']);
    site.pass(5 * SECOND);
    expect(site.round([line('a', 0), late, b, c]).added).toEqual([]);
  });

  it('gives a line of the whole 15 min after a round of several slow questions', () => {
    const site = setup();
    answered(site, HOUR);
    // The last answer has a line written long after the round began.
    site.roundOf([[], [line('new', HOUR + MINUTE)]], 30 * SECOND);
    site.pass(5 * SECOND);
    const late = line('late', HOUR - 14 * MINUTE - 50 * SECOND);
    expect(site.reach()).toBe(WIDE + 65);
    expect(site.roundOf([[late], []]).added).toEqual(['late']);
  });

  it('is never before 10 s before the call', () => {
    const site = setup();
    failed(site, 1);
    answered(site, 5 * SECOND);
    site.pass(MINUTE);
    expect(site.reach()).toBe(30 + 5 + 60 + 10);
  });

  it('is 15 min no more once two in a row failed, until the next answer', () => {
    const site = setup();
    answered(site, HOUR);
    failed(site, 1);
    answered(site, MINUTE);
    expect(failed(site, 4)).toEqual([WIDE + 35 + 30, WIDE + 35 + 60, 100, 130]);
    expect(answered(site, 10 * SECOND)).toEqual([60, WIDE + 125 + 5]);
  });

  it('is the same after an answer that took more than 5 s', () => {
    const site = setup();
    answered(site, HOUR);
    site.roundOf([[]], 5 * SECOND);
    expect(answered(site, 5 * SECOND)).toEqual([20]);
    site.roundOf([[]], 5 * SECOND + 1);
    expect(answered(site, 5 * SECOND)[0]).toBe(WIDE + 11);
  });

  it('does not last longer for the slow answers to its own questions', () => {
    const site = setup();
    answered(site, HOUR);
    const reaches = answered(site, 8 * HOUR, 6 * SECOND);
    expect(Math.max(...reaches)).toBe(WIDE + 11);
    // One round of 10 s every 5 min 30: the first after the time is over.
    expect(reaches.filter((reached) => reached < 60).length).toBeGreaterThan(80);
  });

  it('takes no quick answers for a slow one, nor the wait for a turn', () => {
    const site = setup();
    answered(site, HOUR);
    site.roundOf([[], [], [], []], 2 * SECOND);
    const round = site.overlap.round();
    for (let i = 0; i < 4; i++) {
      site.pass(20 * SECOND);
      round.since();
      round.answered([]);
    }
    round.end();
    expect(answered(site, 5 * SECOND)).toEqual([95]);
  });

  it('takes a round that was given up for no failure', () => {
    const site = setup();
    answered(site, HOUR);
    site.overlap.round().since();
    expect(answered(site, 10 * SECOND)).toEqual([15, 15]);
  });

  it('is over once the clock was set back', () => {
    const site = setup();
    answered(site, 2 * HOUR);
    failed(site, 1);
    answered(site, 10 * SECOND);
    site.pass(-HOUR);
    site.round([]);
    expect(new Set(answered(site, 2 * HOUR))).toEqual(new Set([15]));
  });
});

describe('the outage whose lines are not all asked for', () => {
  /** A site whose rounds are answered every 5 s, and what each outage told, in ms from AT. */
  function watched() {
    const site = setup();
    let ms = 0;
    const told: { at: number; from: number; to: number }[] = [];
    const pass = (by: number) => {
      site.pass(by);
      ms += by;
    };
    function answer(forMs: number, tripMs = 0) {
      for (let passed = 0; passed < forMs; passed += 5 * SECOND + tripMs) {
        pass(5 * SECOND);
        const round = site.overlap.round();
        round.since();
        pass(tripMs);
        round.answered([]);
        const { missed } = round.end();
        if (missed) told.push({ at: ms, from: missed.from - AT, to: missed.to - AT });
      }
    }
    function fail(forMs: number) {
      for (let passed = 0; passed < forMs; passed += 30 * SECOND) {
        pass(30 * SECOND);
        site.overlap.round().since();
        site.overlap.failed();
      }
    }
    return { overlap: site.overlap, told, pass, answer, fail };
  }

  it.each([30 * SECOND, 2 * MINUTE, 25 * MINUTE, 65 * MINUTE])(
    'is none after %i ms of failures that the next rounds go back over',
    (downMs) => {
      const { told, answer, fail } = watched();
      answer(HOUR);
      fail(downMs);
      answer(HOUR);
      expect(told).toEqual([]);
    }
  );

  it.each([80 * MINUTE, 8 * HOUR])('is told at once, and once, after %i ms', (downMs) => {
    const { told, answer, fail } = watched();
    answer(HOUR);
    fail(downMs);
    answer(HOUR);
    const to = HOUR + downMs + 5 * SECOND;
    // The question that failed first left 30 s after the last answer.
    expect(told).toEqual([{ at: to, from: HOUR + 20 * SECOND, to }]);
  });

  it('is told as soon as the late lines of its beginning are out of reach', () => {
    const { told, answer, fail } = watched();
    answer(HOUR);
    fail(72 * MINUTE);
    answer(HOUR);
    expect(told).toHaveLength(1);
    const { at, to } = told[0]!;
    expect(at - to).toBeGreaterThan(2 * MINUTE);
    expect(at - to).toBeLessThan(4 * MINUTE);
  });

  it('is told when no long question is answered in the time its lines may come', () => {
    const { told, overlap, pass, answer, fail } = watched();
    answer(HOUR);
    fail(25 * MINUTE);
    // Only the last minute, then two failures at each longer question.
    answer(5 * SECOND);
    for (let i = 0; i < 8; i++) {
      for (let failures = 0; failures < 2; failures++) {
        pass(20 * SECOND);
        overlap.round().since();
        overlap.failed();
      }
      answer(5 * SECOND);
    }
    answer(HOUR);
    expect(told).toHaveLength(1);
    expect(told[0]!.from).toBe(HOUR + 20 * SECOND);
  });

  it('is told when the tab was hidden while its late lines came', () => {
    const { told, pass, answer, fail } = watched();
    answer(HOUR);
    fail(2 * MINUTE);
    answer(MINUTE);
    pass(HOUR);
    answer(5 * SECOND);
    expect(told).toHaveLength(1);
    answer(HOUR);
    expect(told).toHaveLength(1);
  });

  it.each([1, 2])('is none for a night hidden after %i failures', (failures) => {
    const { told, pass, answer, fail } = watched();
    answer(HOUR);
    fail(failures * 30 * SECOND);
    pass(8 * HOUR);
    answer(HOUR);
    expect(told).toEqual([]);
  });

  it('is none for a night asleep on a question, though the next one fails too', () => {
    const { told, overlap, pass, answer, fail } = watched();
    answer(HOUR);
    overlap.round().since();
    pass(8 * HOUR);
    overlap.failed();
    fail(30 * SECOND);
    answer(HOUR);
    expect(told).toEqual([]);
  });

  it('is none for a question that fails now and then', () => {
    const { told, answer, fail } = watched();
    for (let i = 0; i < 24; i++) {
      answer(5 * MINUTE);
      fail(30 * SECOND);
    }
    answer(HOUR);
    expect(told).toEqual([]);
  });

  /** An outage of 2 min whose late lines have come, then `failures` questions with no answer. */
  function afterLateLines(failures: number) {
    const { told, overlap, pass, answer } = watched();
    answer(HOUR);
    for (let i = 0; i < 4; i++) {
      pass(30 * SECOND);
      overlap.round().since();
      overlap.failed();
    }
    answer(5 * MINUTE + 20 * SECOND);
    for (let i = 0; i < failures; i++) {
      pass(5 * SECOND);
      overlap.round().since();
      overlap.failed();
    }
    pass(15 * SECOND);
    answer(HOUR);
    return told;
  }

  it('is none when one question fails as the late lines have come', () => {
    expect(afterLateLines(1)).toEqual([]);
  });

  it('is told for a second outage that no longer question goes back over', () => {
    const told = afterLateLines(2);
    expect(told).toHaveLength(1);
    // Once its own late lines have come, so that reading again has them.
    const [{ at, to }] = told as [(typeof told)[number]];
    expect(at - to).toBeGreaterThanOrEqual(330 * SECOND);
    expect(at - to).toBeLessThan(340 * SECOND);
  });

  it('is none for two failures with a night hidden between them', () => {
    const { told, pass, answer, fail } = watched();
    answer(HOUR);
    fail(30 * SECOND);
    pass(8 * HOUR);
    fail(30 * SECOND);
    answer(HOUR);
    expect(told).toEqual([]);
  });

  it('is forgotten once the clock was set back', () => {
    const { told, pass, answer, fail } = watched();
    answer(HOUR);
    fail(2 * MINUTE);
    answer(MINUTE);
    pass(-HOUR);
    answer(3 * HOUR);
    expect(told).toEqual([]);
  });

  it('is none for a night asleep, though the first question after it fails', () => {
    const { told, pass, answer, fail } = watched();
    answer(HOUR);
    pass(8 * HOUR);
    fail(30 * SECOND);
    answer(HOUR);
    expect(told).toEqual([]);
  });

  it('is none for slow answers, nor once the clock was set back', () => {
    const { told, pass, answer, fail } = watched();
    answer(HOUR, 6 * SECOND);
    fail(8 * HOUR);
    pass(-10 * HOUR);
    answer(HOUR);
    expect(told).toEqual([]);
  });

  it('goes from the first of two outages close together', () => {
    const { told, answer, fail } = watched();
    answer(HOUR);
    fail(50 * MINUTE);
    answer(MINUTE);
    fail(50 * MINUTE);
    answer(HOUR);
    expect(told).toHaveLength(1);
    expect(told[0]!.from).toBe(HOUR + 20 * SECOND);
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

  it('are none of those from before the 15 min, with no outage', () => {
    const { round } = setup();
    round([line('a', 0)]);
    round([line('b', 16 * MINUTE)]);
    // The clock was set forward: the window is longer than the time that passed.
    const next = [line('a', 0), line('b', 16 * MINUTE), line('c', 17 * MINUTE)];
    expect(round(next).added).toEqual(['c']);
  });

  it('are none of those from before the newest 1000, which one question no longer gives', () => {
    const { round, roundOf } = setup();
    round([line('a', 0)]);
    round(lines(LOG_QUERY_LIMIT, 1));
    expect(round([line('a', 0), line('late', 0)]).added).toEqual([]);
    // Two questions have 1000 lines each.
    const two = setup();
    two.roundOf([[line('a', 0)], []]);
    two.roundOf([[line('a', 0)], lines(LOG_QUERY_LIMIT, 1)]);
    expect(two.roundOf([[line('a', 0), line('late', 0)], []]).added).toEqual(['late']);
    expect(roundOf([[line('new', DAY)], []]).added).toEqual(['new']);
  });

  it('left some out when an answer is full and has none given before', () => {
    const { round } = setup();
    expect(round(lines(LOG_QUERY_LIMIT - 1, 0)).more).toBe(false);
    expect(round(lines(LOG_QUERY_LIMIT, 5_000)).more).toBe(true);
    expect(round(lines(LOG_QUERY_LIMIT, 5_999))).toMatchObject({ more: false });
    expect(round(lines(LOG_QUERY_LIMIT, 6_999))).toMatchObject({ more: true });
  });

  it('left some out when one answer of the round did', () => {
    const { round, roundOf } = setup();
    round([line('a', 0)]);
    const full = lines(LOG_QUERY_LIMIT, 1);
    expect(roundOf([[line('a', 0)], full]).more).toBe(true);
    expect(roundOf([[line('a', 0)], full]).more).toBe(false);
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
    let answeredAt = AT;
    /** How far before the last answered round a question went at most, in seconds. */
    let most = 0;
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
      const startedAt = now;
      const round = overlap.round();
      const had: Written[] = [];
      for (const part of [0, 1]) {
        if (random() < 0.2) pass(Math.floor(random() * 35));
        had.push(...kept.filter((l) => l.part === part && l.comesAt <= now));
        const since = round.since();
        most = Math.max(most, parseInt(since) - (now - answeredAt) / SECOND);
        round.answered(answerOf(part, since));
      }
      const end = random();
      if (end < 0.1) overlap.failed();
      if (end < 0.2) continue;
      answeredAt = startedAt;
      const { added, more } = round.end();
      expect([...added].filter((id) => given.has(id))).toEqual([]);
      for (const id of added) given.add(id);
      const missed = had.filter((l) => !given.has(l.id));
      if (more) mores += 1;
      else expect(missed).toEqual([]);
      // What was said to be left out is not looked for again.
      const lost = new Set(missed.map((l) => l.id));
      kept = kept.filter((l) => !lost.has(l.id) && l.ts > now - DAY / 24 - DAY / 12);
    }
    expect(most).toBeLessThanOrEqual(75 * 60 + 1);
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
