/**
 * `fetch`, until `end` is called. From then on nothing goes out, and a request with no answer yet is
 * stopped. Whoever asked hears nothing: the page is about to go, and must not say that a source has
 * failed. A caller who leaves still ends their own request.
 */
export function createLastingFetch(fetch: typeof globalThis.fetch): {
  fetch: typeof globalThis.fetch;
  end(): void;
} {
  const over = new AbortController();
  /** Settles only when the caller leaves. */
  const silence = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason));
    });

  return {
    async fetch(input, init) {
      const signal = init?.signal;
      signal?.throwIfAborted();
      if (over.signal.aborted) return silence(signal);
      const request = new AbortController();
      // Past the headers too: it ends the read of the body.
      signal?.addEventListener('abort', () => request.abort(signal.reason));
      const stop = () => request.abort();
      over.signal.addEventListener('abort', stop);
      try {
        const response = await fetch(input, { ...init, signal: request.signal });
        if (!over.signal.aborted) return response;
      } catch (error) {
        signal?.throwIfAborted();
        if (!over.signal.aborted) throw error;
      } finally {
        over.signal.removeEventListener('abort', stop);
      }
      return silence(signal);
    },
    end: () => over.abort(),
  };
}
