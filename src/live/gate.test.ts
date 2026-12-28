import { describe, expect, it, vi } from 'vitest';
import { createGate } from './gate';
import { ReadError } from '../data/readError';

/** A gate of two, or the one given, and questions that end when the test says so. */
function setup(together = true, pass = createGate(2, { together })) {
  const ends: Record<string, { answer(): void; fail(error: Error): void }> = {};
  const question = (
    name: string,
    signal = new AbortController().signal,
    options?: { first: boolean }
  ) => {
    const asked = pass(
      signal,
      () =>
        new Promise<string>((resolve, reject) => {
          ends[name] = { answer: () => resolve(name), fail: reject };
        }),
      options
    );
    // A test looks at the failures it expects; the others are no fault of it.
    asked.catch(() => {});
    return asked;
  };
  return { question, ends, out: () => Object.keys(ends) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('createGate', () => {
  it('lets two questions out, and the next in their order as one ends', async () => {
    const { question, ends, out } = setup();
    const [first, second] = ['a', 'b', 'c', 'd'].map((name) => question(name));
    await settle();
    expect(out()).toEqual(['a', 'b']);
    ends.b!.answer();
    expect(await second).toBe('b');
    await settle();
    expect(out()).toEqual(['a', 'b', 'c']);
    ends.a!.fail(new ReadError('rejected', 'Wrong question'));
    await expect(first).rejects.toThrow('Wrong question');
    await settle();
    expect(out()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('drops a question that is given up while it waits, with the reason', async () => {
    const { question, ends, out } = setup();
    const gone = new AbortController();
    question('a');
    question('b');
    const left = question('c', gone.signal);
    question('d');
    gone.abort(new Error('The page is left'));
    await expect(left).rejects.toThrow('The page is left');
    ends.a!.answer();
    await settle();
    expect(out()).toEqual(['a', 'b', 'd']);
    // One given up before it comes takes no place either.
    await expect(question('e', gone.signal)).rejects.toThrow('The page is left');
    ends.b!.answer();
    await settle();
    expect(out()).toEqual(['a', 'b', 'd']);
  });

  it('ends those that wait with the one that finds the tool down, and goes on after', async () => {
    const { question, ends, out } = setup();
    const down = new ReadError('down', 'Prometheus does not answer.');
    const [first, second, third, fourth] = ['a', 'b', 'c', 'd'].map((name) => question(name));
    await settle();
    ends.a!.fail(down);
    for (const asked of [first, third, fourth]) await expect(asked).rejects.toBe(down);
    ends.b!.answer();
    expect(await second).toBe('b');
    question('e');
    await settle();
    expect(out()).toEqual(['a', 'b', 'e']);
  });

  it.each<[string, (end: { answer(): void; fail(error: Error): void }) => void]>([
    ['answers', (end) => end.answer()],
    ['rejects a question', (end) => end.fail(new ReadError('rejected', 'Wrong question'))],
  ])('asks those that wait when one fails while the tool %s', async (_, reply) => {
    const { question, ends, out } = setup();
    const [slow, , third, fourth] = ['a', 'b', 'c', 'd'].map((name) => question(name));
    await settle();
    reply(ends.b!);
    await settle();
    ends.a!.fail(new ReadError('down', 'Prometheus took more than 30 seconds.'));
    await expect(slow).rejects.toThrow('30 seconds');
    await settle();
    expect(out()).toEqual(['a', 'b', 'c', 'd']);
    // Nothing has answered since the third left: the tool hangs from here on.
    const last = question('e');
    const down = new ReadError('down', 'Prometheus does not answer.');
    ends.c!.fail(down);
    for (const asked of [third, last]) await expect(asked).rejects.toBe(down);
    ends.d!.answer();
    expect(await fourth).toBe('d');
  });

  it('lets a first one go before those that wait, and after another first', async () => {
    const { question, ends, out } = setup();
    for (const name of ['a', 'b', 'c']) question(name);
    for (const name of ['x', 'y']) question(name, undefined, { first: true });
    await settle();
    expect(out()).toEqual(['a', 'b']);
    for (const name of ['a', 'b', 'x']) {
      ends[name]!.answer();
      await settle();
    }
    expect(out()).toEqual(['a', 'b', 'x', 'y', 'c']);
  });

  it('does not fail a first one with those that wait', async () => {
    const { question, ends, out } = setup();
    const down = new ReadError('down', 'Prometheus does not answer.');
    question('a');
    question('b');
    const third = question('c');
    const poll = question('x', undefined, { first: true });
    await settle();
    ends.a!.fail(down);
    await expect(third).rejects.toBe(down);
    await settle();
    expect(out()).toEqual(['a', 'b', 'x']);
    // One that finds the tool down ends those that wait, as any other.
    const last = question('d');
    ends.x!.fail(down);
    for (const asked of [poll, last]) await expect(asked).rejects.toBe(down);
  });

  it('only counts when several tools share it: one down fails no other', async () => {
    const { question, ends, out } = setup(false);
    const [first, , third] = ['a', 'b', 'c'].map((name) => question(name));
    await settle();
    ends.a!.fail(new ReadError('down', 'Operation took more than 35 seconds.'));
    await expect(first).rejects.toThrow('Operation');
    await settle();
    expect(out()).toEqual(['a', 'b', 'c']);
    ends.c!.answer();
    expect(await third).toBe('c');
  });

  it('keeps no listener on the signal of a question that has ended', async () => {
    const { question, ends } = setup();
    const { signal } = new AbortController();
    const added = vi.spyOn(signal, 'addEventListener');
    const removed = vi.spyOn(signal, 'removeEventListener');
    question('a');
    question('b');
    const waited = question('c', signal);
    await settle();
    ends.a!.answer();
    await settle();
    ends.c!.answer();
    await waited;
    expect(added).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledTimes(1);
  });
});

describe('a gate where two at most pass those that wait', () => {
  /** One place, taken by `a`, and what leaves after it. */
  async function busy() {
    const site = setup(false, createGate(1, { together: false, passes: 2 }));
    const { question, ends, out } = site;
    question('a');
    await settle();
    return {
      question,
      /** One that goes before those that wait. */
      first: (name: string) => question(name, undefined, { first: true }),
      /** Ends the one that is out. */
      async end(error?: Error) {
        const { answer, fail } = ends[out().at(-1)!]!;
        if (error) fail(error);
        else answer();
        await settle();
      },
      out,
    };
  }

  it('lets the oldest go once two that go first have passed it, then two more', async () => {
    const { question, first, end, out } = await busy();
    for (const name of ['b', 'c']) question(name);
    for (const name of ['v', 'w', 'x', 'y', 'z']) first(name);
    for (let i = 0; i < 7; i++) await end();
    expect(out()).toEqual(['a', 'v', 'w', 'b', 'x', 'y', 'c', 'z']);
  });

  it('counts from none again once none waits', async () => {
    const { question, first, end, out } = await busy();
    const left = new AbortController();
    question('b', left.signal);
    for (const name of ['v', 'w', 'x', 'y', 'z']) first(name);
    await end();
    await end();
    expect(out()).toEqual(['a', 'v', 'w']);
    left.abort(new Error('The page is left'));
    question('c');
    for (let i = 0; i < 4; i++) await end();
    expect(out()).toEqual(['a', 'v', 'w', 'x', 'y', 'c', 'z']);
  });

  it('counts none that goes while none waits', async () => {
    const { question, first, end, out } = await busy();
    for (const name of ['v', 'w', 'x', 'y', 'z']) first(name);
    await end();
    await end();
    question('b');
    for (let i = 0; i < 4; i++) await end();
    expect(out()).toEqual(['a', 'v', 'w', 'x', 'y', 'b', 'z']);
  });

  it('fails nobody with one that finds its tool down', async () => {
    const { question, first, end, out } = await busy();
    const waits = question('b');
    first('x');
    await end(new ReadError('down', 'Loki does not answer.'));
    await end(new ReadError('down', 'slurmrestd does not answer.'));
    await end();
    expect(await waits).toBe('b');
    expect(out()).toEqual(['a', 'x', 'b']);
  });
});
