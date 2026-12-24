import { describe, expect, it, vi } from 'vitest';
import { createGate } from './gate';
import { ReadError } from '../data/readError';

/** A gate of two, and questions that end when the test says so. */
function setup() {
  const pass = createGate(2);
  const ends: Record<string, { answer(): void; fail(error: Error): void }> = {};
  const question = (name: string, signal = new AbortController().signal) => {
    const asked = pass(
      signal,
      () =>
        new Promise<string>((resolve, reject) => {
          ends[name] = { answer: () => resolve(name), fail: reject };
        })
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
