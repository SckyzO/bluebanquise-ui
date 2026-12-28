// How many questions are out at once: the others wait for their turn.
import { ReadError } from '../data/readError';

/**
 * Runs `ask` when its turn comes. `signal` ends the wait; `ask` ends itself with its own. `first`
 * goes before those that wait, and does not fail with them.
 */
export type Gate = <T>(
  signal: AbortSignal,
  ask: () => Promise<T>,
  options?: { first?: boolean }
) => Promise<T>;

type Place = { go(): void; fail(error: unknown): void };

type Options = {
  /**
   * When one question finds the tool down, those that wait fail with it: they would each find the
   * same, one time limit after the other. Not when the tool has answered another since that one
   * left: one slow or failing question is not a tool that hangs. Not for a gate whose questions go
   * to several tools: one of them down says nothing of the others.
   */
  together: boolean;
};

/** At most `limit` questions at once, in the order they come. */
export const createGate = (limit: number, options: Options): Gate =>
  createSharedGate(limit)(options);

/**
 * The same for several tools that share the `limit`: each call makes the gate of one tool, whose
 * questions fail `together` with no other tool's.
 */
export function createSharedGate(limit: number): (options: Options) => Gate {
  let out = 0;
  const ahead = new Set<Place>();
  const waiting = new Set<Place>();

  function next() {
    const [place] = [...ahead, ...waiting];
    if (place === undefined || out >= limit) return;
    out += 1;
    place.go();
  }

  /** `lines` are those it waits in. */
  const turn = (signal: AbortSignal, lines: Set<Place>[]) =>
    new Promise<void>((resolve, reject) => {
      const leave = () => {
        for (const line of lines) line.delete(place);
        signal.removeEventListener('abort', given);
      };
      const place: Place = {
        go: () => (leave(), resolve()),
        fail: (error) => (leave(), reject(error as Error)),
      };
      const given = () => place.fail(signal.reason);
      signal.addEventListener('abort', given);
      for (const line of lines) line.add(place);
      next();
    });

  return ({ together }) => {
    /** How many answers have come, a refusal or a rejection being one too. */
    let answers = 0;
    /** Those of `waiting` that ask this tool. */
    const mine = new Set<Place>();

    return async (signal, ask, { first = false } = {}) => {
      signal.throwIfAborted();
      await turn(signal, first ? [ahead] : [waiting, mine]);
      const before = answers;
      try {
        const answer = await ask();
        answers += 1;
        return answer;
      } catch (error) {
        if (error instanceof ReadError) {
          if (error.kind !== 'down') answers += 1;
          else if (together && answers === before) {
            for (const place of [...mine]) place.fail(error);
          }
        }
        throw error;
      } finally {
        out -= 1;
        next();
      }
    };
  };
}
