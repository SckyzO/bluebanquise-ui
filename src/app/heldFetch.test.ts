import { describe, expect, it, vi } from 'vitest';
import { createHeldFetch } from './heldFetch';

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
  return { asked, ...createHeldFetch(fetch) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('a fetch that can be held', () => {
  it('sends nothing while held, then what was asked meanwhile', async () => {
    const { asked, fetch, hold } = server();
    const release = hold();
    const answer = fetch('/me');
    await settle();
    expect(asked).toHaveLength(0);
    release();
    await settle();
    asked[0]!.answer('jdoe');
    expect(await (await answer).text()).toBe('jdoe');
  });

  it('takes back a request with no answer yet, and sends it again once released', async () => {
    const { asked, fetch, hold } = server();
    const answer = fetch('/me');
    const release = hold();
    expect(asked[0]!.signal.aborted).toBe(true);
    await settle();
    expect(asked).toHaveLength(1);
    release();
    await settle();
    expect(asked.map(({ url }) => url)).toEqual(['/me', '/me']);
    asked[1]!.answer('jdoe');
    expect(await (await answer).text()).toBe('jdoe');
  });

  it('drops an answer that came as the request was taken back', async () => {
    const { asked, fetch, hold } = server();
    const answer = fetch('/me');
    asked[0]!.answer('too late');
    const release = hold();
    release();
    await settle();
    asked[1]!.answer('jdoe');
    expect(await (await answer).text()).toBe('jdoe');
  });

  it('leaves alone a request that has its answer', async () => {
    const { asked, fetch, hold } = server();
    const answer = fetch('/me');
    asked[0]!.answer('jdoe');
    const response = await answer;
    hold();
    expect(asked[0]!.signal.aborted).toBe(false);
    expect(await response.text()).toBe('jdoe');
  });

  it('gives the reason of a caller who leaves, held or not, and asks no more for them', async () => {
    const { asked, fetch, hold } = server();
    const why = new Error('the page is gone');
    const out = new AbortController();
    const sent = expect(fetch('/a', { signal: out.signal })).rejects.toBe(why);
    out.abort(why);
    await sent;
    const release = hold();
    const late = new AbortController();
    const held = expect(fetch('/b', { signal: late.signal })).rejects.toBe(why);
    late.abort(why);
    await held;
    release();
    await settle();
    expect(asked.map(({ url }) => url)).toEqual(['/a']);
  });

  it('passes on a failure', async () => {
    const down = new TypeError('Failed to fetch');
    const { fetch } = createHeldFetch(() => Promise.reject(down));
    await expect(fetch('/me')).rejects.toBe(down);
  });
});
