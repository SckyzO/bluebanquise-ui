// What the reads of the packs and the federator share: how many are out at once, and how long a
// server is left alone.
import type { PackId } from '../data/model';
import { ReadError } from '../data/readError';
import type { SummaryV1 } from '../data/wire';
import type { Clock } from './clock';
import { createGate } from './gate';
import type { Http } from './http';

export type PackServer = PackId | 'cluster';

/**
 * How long a proposed route is left alone after a 404, and after two in a row. The first may come
 * from Apache while it reloads; a site without the route gains it when its role runs.
 */
export const ABSENT_ONCE_MS = 60_000;
export const ABSENT_MS = 3_600_000;

/** How many reads of all these servers are out at once. */
const AT_ONCE = 2;

/**
 * How long after its summary the lists of a pack come back from a wait. A list that hangs would
 * else hold the pack at the end of each one, and the summary would never answer again.
 */
export const LISTS_AFTER_MS = 1_000;

/**
 * One `Http` per server. Each API is one process, so it is asked one thing at a time. When a read
 * has to leave its server alone, those that wait for it fail with the same sentence, and so do the
 * next ones until the wait is over, with nothing sent: each could open the browser's login window.
 * Any other failure is of its own route: the next read goes out.
 *
 * `first` is for the read that matters most, the summary of a pack: it goes before the others that
 * are due, and comes back from a wait before them.
 */
export function createPacks({
  http,
  clock,
}: {
  http: Http;
  clock: Clock;
}): (server: PackServer, options?: { first?: boolean }) => Http {
  // They only count: a server that hangs says nothing of the others, and has a wait for its own.
  const places = createGate(AT_ONCE, { together: false });

  function createServer(): (first: boolean) => Http {
    const turn = createGate(1, { together: false });
    let alone: { error: ReadError; since: number; ms: number } | null = null;

    /**
     * Throws the failure that has the server left alone, while its wait lasts. `unasked` for a read
     * that is not the one that failed.
     */
    function checkWait(first: boolean, unasked: boolean) {
      if (alone === null) return;
      // A clock that went back must not stretch the wait by as much: it counts from here.
      alone.since = Math.min(alone.since, clock.now());
      const leftMs = alone.since + alone.ms - clock.now();
      if (leftMs <= 0) {
        // Forgotten: a clock set back later would bring it again.
        alone = null;
        return;
      }
      const { kind, message, refusedLogin } = alone.error;
      const waitMs = leftMs + (first ? 0 : LISTS_AFTER_MS);
      throw new ReadError(kind, message, { waitMs, refusedLogin, unasked });
    }

    return (first) => ({
      json(name, url, check, signal) {
        // Its server's place first: the read that waits for one of all holds it.
        const ask = async () => {
          // Here and not before its turn: the read before it may have begun a wait.
          checkWait(first, true);
          try {
            return await places(signal, () => http.json(name, url, check, signal));
          } catch (error) {
            if (error instanceof ReadError && error.waitMs !== undefined) {
              alone = { error, since: clock.now(), ms: error.waitMs };
              checkWait(first, false);
            }
            throw error;
          }
        };
        return turn(signal, ask, { first });
      },
    });
  }

  const servers: Record<PackServer, (first: boolean) => Http> = {
    supervision: createServer(),
    operation: createServer(),
    slurm: createServer(),
    cluster: createServer(),
  };
  return (server, { first = false } = {}) => servers[server](first);
}

/**
 * Whether a summary says something else of a host than the one before: its state or its text, or
 * that it comes or goes. Not its `as_of`, which moves at each pass.
 */
export function hostsChanged(before: SummaryV1, after: SummaryV1): boolean {
  const names = Object.keys(after.hosts);
  return (
    names.length !== Object.keys(before.hosts).length ||
    names.some((name) => {
      const { state, text } = after.hosts[name];
      const was = before.hosts[name];
      return was?.state !== state || was.text !== text;
    })
  );
}
