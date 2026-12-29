import { describe, expect, it } from 'vitest';
import { ReadError } from '../data/readError';
import { createLokiDown } from './lokiDown';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const NEVER = new AbortController().signal;

/** A read every 30 s, on a clock that begins at 0. */
function setup() {
  let now = 0;
  const down = createLokiDown({ now: () => now }, 30 * SECOND);
  const pass = (ms: number) => (now += ms);
  const answer = () => down.note(NEVER, () => Promise.resolve());
  /** A question that fails after `tripMs`. */
  async function fail(tripMs = 0, error: Error = new ReadError('down', 'Down.'), signal = NEVER) {
    const asked = down.note(signal, () => {
      pass(tripMs);
      return Promise.reject(error);
    });
    await expect(asked).rejects.toBe(error);
  }
  return { down, pass, answer, fail };
}

describe('the last outage of Loki', () => {
  it('goes from the last answer to the next one, after two failures', async () => {
    const { down, pass, answer, fail } = setup();
    await answer();
    pass(30 * SECOND);
    await fail();
    pass(30 * SECOND);
    await fail();
    expect(down.last()).toBeNull();
    pass(30 * SECOND);
    await answer();
    expect(down.last()).toEqual({
      from: 0,
      to: 90 * SECOND,
      failedAt: 30 * SECOND,
      lateUntil: 420 * SECOND,
    });
  });

  it('is none for a lone failure, a refusal, nor reads given up', async () => {
    const { down, answer, fail } = setup();
    await answer();
    await fail();
    await answer();
    await fail(0, new ReadError('rejected', 'parse error'));
    await fail(0, new ReadError('rejected', 'parse error'));
    await answer();
    await fail(0, new ReadError('down', 'Down.'), AbortSignal.abort());
    await fail(0, new ReadError('down', 'Down.'), AbortSignal.abort());
    await answer();
    expect(down.last()).toBeNull();
  });

  it('does not join two failures with a night between them', async () => {
    const { down, pass, answer, fail } = setup();
    await answer();
    await fail();
    pass(8 * HOUR);
    await fail();
    await answer();
    expect(down.last()).toBeNull();
    // Nor two failures with the answer of the next day.
    await fail();
    await fail();
    pass(8 * HOUR);
    await answer();
    expect(down.last()).toBeNull();
    // Nor one that was out all night with the next.
    await fail(8 * HOUR);
    await fail();
    await answer();
    expect(down.last()!.to - down.last()!.from).toBeLessThanOrEqual(30 * SECOND);
  });

  it('is one with an outage whose lines were still on their way', async () => {
    const { down, pass, answer, fail } = setup();
    await answer();
    const outage = async () => {
      pass(30 * SECOND);
      await fail();
      await fail();
      pass(30 * SECOND);
      await answer();
    };
    await outage();
    pass(MINUTE);
    await answer();
    await outage();
    expect(down.last()).toMatchObject({ from: 0, to: 3 * MINUTE, failedAt: 30 * SECOND });
    pass(HOUR);
    await answer();
    await outage();
    expect(down.last()!.from).toBe(63 * MINUTE);
  });

  it('is one with an outage that nothing answered after its last lines had come', async () => {
    const { down, pass, answer, fail } = setup();
    await answer();
    pass(30 * SECOND);
    await fail();
    await fail();
    pass(30 * SECOND);
    await answer();
    const { lateUntil } = down.last()!;
    pass(lateUntil - MINUTE - 5 * SECOND);
    await answer();
    // The next question leaves after `lateUntil`, and has no answer.
    pass(30 * SECOND);
    await fail();
    await fail();
    pass(30 * SECOND);
    await answer();
    expect(down.last()).toMatchObject({ from: 0, failedAt: 30 * SECOND });
    expect(down.last()!.lateUntil).toBeGreaterThan(lateUntil);
  });

  it('is forgotten once the clock was set back to before its end', async () => {
    const { down, pass, answer, fail } = setup();
    await fail();
    await fail();
    pass(MINUTE);
    await answer();
    expect(down.last()?.from).toBe(-Infinity);
    pass(-30 * SECOND);
    await answer();
    expect(down.last()).toBeNull();
  });
});
