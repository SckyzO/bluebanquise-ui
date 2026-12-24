// What the reads of the packs and the federator share: how many are out at once, and how long a
// server is left alone.
import type { PackId } from '../data/model';
import { ReadError } from '../data/readError';
import type { SummaryV1 } from '../data/wire';
import type { Clock } from './clock';
import { createGate } from './gate';
import type { Http } from './http';

export type PackServer = PackId | 'cluster';

/** How long a proposed route that is a 404 is left alone: a site gains one when its role runs. */
export const ABSENT_MS = 3_600_000;

/** How many reads of all these servers are out at once. */
const AT_ONCE = 2;

/**
 * One `Http` per server. Each API is one process, so it is asked one thing at a time. When a read
 * has to leave its server alone, those that wait for it fail with the same sentence, and so do the
 * next ones until the wait is over, with nothing sent: each could open the browser's login window.
 */
export function createPacks({
  http,
  clock,
}: {
  http: Http;
  clock: Clock;
}): (server: PackServer) => Http {
  // It only counts: a server that hangs says nothing of the others.
  const places = createGate(AT_ONCE, { together: false });

  function createServer(): Http {
    const turn = createGate(1, { together: true });
    let alone: { error: ReadError; since: number; ms: number } | null = null;

    function leftMs(): number {
      if (alone === null) return 0;
      // A clock that went back must not stretch the wait by as much: it counts from here.
      alone.since = Math.min(alone.since, clock.now());
      return alone.since + alone.ms - clock.now();
    }

    return {
      async json(name, url, check, signal) {
        const waitMs = leftMs();
        if (alone !== null && waitMs > 0) {
          const { kind, message, refusedLogin } = alone.error;
          throw new ReadError(kind, message, { waitMs, refusedLogin });
        }
        // Its server's place first: the read that waits for one of all holds it.
        return turn(signal, async () => {
          try {
            return await places(signal, () => http.json(name, url, check, signal));
          } catch (error) {
            if (error instanceof ReadError && error.waitMs !== undefined) {
              alone = { error, since: clock.now(), ms: error.waitMs };
            }
            throw error;
          }
        });
      },
    };
  }

  const servers: Record<PackServer, Http> = {
    supervision: createServer(),
    operation: createServer(),
    slurm: createServer(),
    cluster: createServer(),
  };
  return (server) => servers[server];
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
