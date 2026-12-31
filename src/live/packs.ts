// What the reads of the packs and the federator share: how many are out at once, and how long a
// server is left alone.
import type { PackId } from '../data/model';
import { isOnlySilent } from '../data/normalize/summaries';
import { ReadError } from '../data/readError';
import type { SummaryV1 } from '../data/wire';
import type { Clock } from './clock';
import { createGate } from './gate';
import type { HttpReader } from './http';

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
 * How long after its summary the other reads of a pack come back from a wait, and the one that hung
 * after them. It would else hold the pack at the end of each wait, and the summary would never
 * answer again.
 */
export const LISTS_AFTER_MS = 1_000;

/** A failure after which nothing is asked for `ms`. */
type Wait = { error: ReadError; since: number; ms: number };

/**
 * One `Http` per route, or family of routes, of a server. Each API is one process, so it is asked
 * one thing at a time. When a read has to leave its server alone, those that wait for it fail with
 * the same sentence, and so do the next ones until the wait is over, with nothing sent: each could
 * open the browser's login window. Any other failure is of its own route: the next read goes out.
 *
 * A route that hangs may be behind that window, so the first time its server is left alone. When it
 * hangs again though the server has answered another route since, the server accepts the login and
 * works: that route alone is left alone, for as long as it hangs. A family waits as one.
 *
 * `first` is for the read that matters most, the summary of a pack: it goes before the others that
 * are due, and comes back from a wait before them.
 */
export function createPacks({
  http,
  clock,
}: {
  http: HttpReader;
  clock: Clock;
}): (server: PackServer, options?: { first?: boolean }) => HttpReader {
  // They only count: a server that hangs says nothing of the others, and has a wait for its own.
  const places = createGate(AT_ONCE, { together: false });

  /** What is left of a wait, in ms. */
  function leftOf(wait: Wait): number {
    // A clock that went back must not stretch the wait by as much: it counts from here.
    wait.since = Math.min(wait.since, clock.now());
    const leftMs = wait.since + wait.ms - clock.now();
    if (leftMs > 0) return leftMs;
    // Over for good: a clock set back later would bring it again.
    wait.ms = 0;
    return 0;
  }

  function createServer(): (first: boolean) => HttpReader {
    const turn = createGate(1, { together: false });
    let alone: Wait | null = null;
    /** How many answers it has given, a refusal being one too. */
    let answers = 0;

    return (first) => {
      /** The wait of this route alone. */
      let own: Wait | null = null;
      /**
       * The URLs that hung and have not answered since: another of the family that answers, the
       * details of one host for instance, says nothing of them.
       */
      const hung = new Set<string>();
      /** How many answers the server had given at the last hang. */
      let hungAt = 0;

      /** Throws the failure of a wait that lasts. `unasked` when another read began it. */
      function checkWait(wait: Wait | null, afterMs: number, unasked: boolean) {
        if (wait === null) return;
        const leftMs = leftOf(wait);
        if (leftMs === 0) return;
        const { kind, message, refusedLogin, ofBbui } = wait.error;
        const waitMs = leftMs + afterMs;
        throw new ReadError(kind, message, { waitMs, refusedLogin, unasked, ofBbui });
      }
      function checkServer(unasked: boolean) {
        const place = first ? 0 : hung.size === 0 ? 1 : 2;
        checkWait(alone, place * LISTS_AFTER_MS, unasked);
      }

      function answered(url: string) {
        answers += 1;
        hung.delete(url);
      }
      /** Begins the wait that a failure asks for, and throws that of the server. */
      function leaveAlone(url: string, error: ReadError, ms: number) {
        const wait = { error, since: clock.now(), ms };
        // A 401 is of the login, whatever the route.
        if (!error.refusedLogin) {
          const works = hung.size > 0 && answers > hungAt;
          hung.add(url);
          hungAt = answers;
          if (works) {
            own = wait;
            return;
          }
        }
        alone = wait;
        checkServer(false);
      }

      return {
        json(name, url, check, signal) {
          // Its server's place first: the read that waits for one of all holds it.
          const ask = async () => {
            // Here and not before its turn: the read before it may have begun a wait.
            checkServer(true);
            checkWait(own, 0, !hung.has(url));
            try {
              const answer = await places(signal, () => http.json(name, url, check, signal));
              answered(url);
              return answer;
            } catch (error) {
              // The caller gave it up, for a reason of its own: the server said nothing.
              if (error instanceof ReadError && !signal.aborted) {
                if (error.kind !== 'down') answered(url);
                else if (error.waitMs !== undefined) leaveAlone(url, error, error.waitMs);
              }
              throw error;
            }
          };
          return turn(signal, ask, { first });
        },
      };
    };
  }

  const servers: Record<PackServer, (first: boolean) => HttpReader> = {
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

const isSilentNode = ({ hosts }: SummaryV1, name: string) => isOnlySilent(hosts[name]?.text ?? '');

/** Whether Slurm no longer hears a node in production, as it does one that was just resumed. */
export const nodesSilent = (before: SummaryV1, after: SummaryV1): boolean =>
  Object.keys(after.hosts).some((name) => isSilentNode(after, name) && !isSilentNode(before, name));
