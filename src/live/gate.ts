// How many questions are out at once: the others wait for their turn.
import { ReadError } from './http';

/** Runs `ask` when its turn comes. `signal` ends the wait; `ask` ends itself with its own. */
export type Gate = <T>(signal: AbortSignal, ask: () => Promise<T>) => Promise<T>;

/**
 * At most `limit` questions at once, in the order they come. When one finds the tool down, those
 * that wait fail with it: they would each find the same, one time limit after the other.
 */
export function createGate(limit: number): Gate {
  let out = 0;
  const waiting = new Set<{ go(): void; fail(error: unknown): void }>();

  function next() {
    const [first] = waiting;
    if (first === undefined || out >= limit) return;
    out += 1;
    first.go();
  }

  const turn = (signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const leave = () => {
        waiting.delete(place);
        signal.removeEventListener('abort', given);
      };
      const place = {
        go: () => (leave(), resolve()),
        fail: (error: unknown) => (leave(), reject(error as Error)),
      };
      const given = () => place.fail(signal.reason);
      signal.addEventListener('abort', given);
      waiting.add(place);
      next();
    });

  return async (signal, ask) => {
    signal.throwIfAborted();
    await turn(signal);
    try {
      return await ask();
    } catch (error) {
      if (error instanceof ReadError && error.kind === 'down') {
        for (const place of [...waiting]) place.fail(error);
      }
      throw error;
    } finally {
      out -= 1;
      next();
    }
  };
}
