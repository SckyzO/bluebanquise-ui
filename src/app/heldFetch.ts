export type HeldFetch = {
  fetch: typeof globalThis.fetch;
  /**
   * From now on nothing goes out, and a request with no answer yet is taken back. Gives back what
   * lets them all go, those taken back once more: every request has to be a read.
   */
  hold(): () => void;
};

/** `fetch`, with a way to hold it: whoever asked waits, and knows nothing of it. */
export function createHeldFetch(fetch: typeof globalThis.fetch): HeldFetch {
  let held = false;
  const waiting = new Set<() => void>();
  /** Takes back each request that has no answer yet. */
  const unanswered = new Set<() => void>();

  const released = (signal: AbortSignal | null | undefined) =>
    new Promise<void>((resolve, reject) => {
      waiting.add(resolve);
      signal?.addEventListener('abort', () => {
        waiting.delete(resolve);
        reject(signal.reason);
      });
    });

  return {
    async fetch(input, init) {
      const signal = init?.signal;
      for (;;) {
        if (held) await released(signal);
        signal?.throwIfAborted();
        const request = new AbortController();
        // Past the headers too: it ends the read of the body.
        const leave = () => request.abort(signal?.reason);
        signal?.addEventListener('abort', leave);
        let takenBack = false;
        const takeBack = () => {
          takenBack = true;
          request.abort();
        };
        unanswered.add(takeBack);
        try {
          const response = await fetch(input, { ...init, signal: request.signal });
          if (!takenBack) return response;
        } catch (error) {
          if (!takenBack) throw error;
        } finally {
          unanswered.delete(takeBack);
        }
        signal?.removeEventListener('abort', leave);
      }
    },
    hold() {
      held = true;
      for (const takeBack of unanswered) takeBack();
      return () => {
        held = false;
        for (const go of waiting) go();
        waiting.clear();
      };
    },
  };
}
