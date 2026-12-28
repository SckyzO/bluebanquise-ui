// How many questions are out at once: the others wait for their turn.
import { ReadError } from '../data/readError';

/**
 * Runs `ask` when its turn comes. `signal` ends the wait; `ask` ends itself with its own. `first`
 * goes before those that wait, but not after `passes` in a row (`createGate`), and does not fail
 * with them.
 */
export type Gate = <T>(
  signal: AbortSignal,
  ask: () => Promise<T>,
  options?: { first?: boolean }
) => Promise<T>;

type Place = { go(): void; fail(error: unknown): void };

/**
 * At most `limit` questions at once, in the order they come. With `together`, when one finds the
 * tool down, those that wait fail with it: they would each find the same, one time limit after the
 * other. Not when the tool has answered another since that one left: one slow or failing question
 * is not a tool that hangs. A gate that several tools share is not `together`: one of them down
 * says nothing of the others. After `passes` questions in a row that went `first` while others
 * waited, the oldest of those goes: else two tools that hang could keep them waiting for ever.
 */
export function createGate(
  limit: number,
  { together, passes = Infinity }: { together: boolean; passes?: number }
): Gate {
  let out = 0;
  /** How many answers have come, a refusal or a rejection being one too. */
  let answers = 0;
  const ahead = new Set<Place>();
  const waiting = new Set<Place>();
  /** How many went first in a row while one waited. */
  let passed = 0;

  function next() {
    const [place] = passed < passes ? [...ahead, ...waiting] : [...waiting, ...ahead];
    if (place === undefined || out >= limit) return;
    out += 1;
    passed = ahead.has(place) ? passed + 1 : 0;
    place.go();
  }

  const turn = (signal: AbortSignal, line: Set<Place>) =>
    new Promise<void>((resolve, reject) => {
      const leave = () => {
        line.delete(place);
        if (waiting.size === 0) passed = 0;
        signal.removeEventListener('abort', given);
      };
      const place: Place = {
        go: () => (leave(), resolve()),
        fail: (error) => (leave(), reject(error as Error)),
      };
      const given = () => place.fail(signal.reason);
      signal.addEventListener('abort', given);
      line.add(place);
      next();
    });

  return async (signal, ask, { first = false } = {}) => {
    signal.throwIfAborted();
    await turn(signal, first ? ahead : waiting);
    const before = answers;
    try {
      const answer = await ask();
      answers += 1;
      return answer;
    } catch (error) {
      if (error instanceof ReadError) {
        if (error.kind !== 'down') answers += 1;
        else if (together && answers === before) {
          for (const place of [...waiting]) place.fail(error);
        }
      }
      throw error;
    } finally {
      out -= 1;
      next();
    }
  };
}
