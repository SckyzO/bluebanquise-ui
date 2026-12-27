import { describe, expect, it, vi } from 'vitest';
import { createLastingFetch } from './lastingFetch';

/** A server that answers when the test says so, and a browser that ends what is aborted. */
function server() {
  const asked: { url: string; signal: AbortSignal; answer: (text: string) => void }[] = [];
  const fetch = vi.fn(
    (input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const signal = init!.signal!;
        signal.addEventListener('abort', () => reject(signal.reason));
        asked.push({
          url: input as string,
          signal,
          answer: (text) => resolve(new Response(text)),
        });
      })
  );
  return { asked, ...createLastingFetch(fetch) };
}
const turn = () => new Promise((resolve) => setTimeout(resolve));
/** Whether `asking` has neither an answer nor a failure. */
const hearsNothing = async (asking: Promise<unknown>) => {
  const settled = vi.fn();
  asking.then(settled, settled);
  await turn();
  return settled.mock.calls.length === 0;
};

describe('a fetch that ends', () => {
  it('gives the answers and the failures until then', async () => {
    const { asked, fetch } = server();
    const answer = fetch('/me');
    asked[0]!.answer('jdoe');
    expect(await (await answer).text()).toBe('jdoe');
    const down = new TypeError('Failed to fetch');
    await expect(createLastingFetch(() => Promise.reject(down)).fetch('/me')).rejects.toBe(down);
  });

  it('then sends nothing, and stops what has no answer: nobody hears of it', async () => {
    const { asked, fetch, end } = server();
    const sent = fetch('/a');
    end();
    expect(asked[0]!.signal.aborted).toBe(true);
    expect(await hearsNothing(sent)).toBe(true);
    expect(await hearsNothing(fetch('/b'))).toBe(true);
    expect(asked.map(({ url }) => url)).toEqual(['/a']);
  });

  it('drops an answer that comes as it ends', async () => {
    const { asked, fetch, end } = server();
    const sent = fetch('/a');
    asked[0]!.answer('too late');
    end();
    expect(await hearsNothing(sent)).toBe(true);
  });

  it('leaves alone a request that has its answer', async () => {
    const { asked, fetch, end } = server();
    const sent = fetch('/me');
    asked[0]!.answer('jdoe');
    const response = await sent;
    end();
    expect(asked[0]!.signal.aborted).toBe(false);
    expect(await response.text()).toBe('jdoe');
  });

  it('gives a caller who leaves their own reason, before the end, with it and after', async () => {
    const { fetch, end } = server();
    const why = new Error('the page is gone');
    const [before, during, after] = [0, 1, 2].map(() => new AbortController()) as [
      AbortController,
      AbortController,
      AbortController,
    ];
    const first = expect(fetch('/a', { signal: before.signal })).rejects.toBe(why);
    before.abort(why);
    await first;
    const second = expect(fetch('/b', { signal: during.signal })).rejects.toBe(why);
    end();
    during.abort(why);
    await second;
    const third = expect(fetch('/c', { signal: after.signal })).rejects.toBe(why);
    after.abort(why);
    await third;
    await expect(fetch('/d', { signal: after.signal })).rejects.toBe(why);
  });
});
