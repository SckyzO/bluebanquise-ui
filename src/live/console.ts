// The consoles that a page follows: each reads on from its last answer.
import type { ConsoleRead } from '../data/model';
import { appendConsole, NO_CONSOLE, type ConsoleText } from '../data/normalize/console';
import { NO_PART } from '../data/normalize/parts';
import type { OperationConsole } from '../data/wire';
import type { Clock } from './clock';
import type { HttpReader } from './http';
import { createPoller, RETRY_MS } from './poller';
import type { Reads } from './reads';

const PERIOD_MS = 5_000;
/** What the pack gives of a log at first: its last 64 KiB. */
const FIRST_BYTES = 65_536;

/** The first answer, without the end of a line whose start the pack has left out. */
function fromWholeLine(answer: OperationConsole): OperationConsole {
  if (answer.offset <= FIRST_BYTES) return answer;
  return { ...answer, text: answer.text.slice(answer.text.indexOf('\n') + 1) };
}

/** Where the next answer goes on from. The offset is the pack's own: `text` has lost some bytes. */
const sinceOf = ({ offset, inode }: OperationConsole) =>
  `?${new URLSearchParams({ offset: String(offset), inode: String(inode) })}`;

export function createConsoles({
  route: { name, url, check },
  http,
  isKnown,
  clock,
  now,
}: {
  route: Reads['console'];
  /** One for all the hosts: it remembers the hangs of the route (packs.ts). */
  http: HttpReader;
  /** Whether the site has this host. One that it does not have is not asked for. */
  isKnown(host: string): boolean;
  clock: Clock;
  now(): number;
}): {
  /** Follows a console from the next `start` on, until the returned function is called. */
  tail(host: string, onChange: (read: ConsoleRead) => void): () => void;
  /** Reads at once those that do not run yet, and stops those of a host the site has no more. */
  start(): void;
  /** Stops the reads, and keeps the lines. */
  stop(): void;
  /** Reads now rather than at the end of the period. */
  refresh(): void;
  /** Stops, and drops the lines: what comes next starts the log again. */
  drop(): void;
} {
  type Tail = { start(): void; stop(): void; refresh(): void; drop(): void };
  const tails = new Set<Tail>();
  /** On a copy: a listener may leave within its call, or make another leave. */
  function each(run: (tail: Tail) => void) {
    for (const tail of [...tails]) if (tails.has(tail)) run(tail);
  }

  return {
    tail(host, onChange) {
      let last: { answer: OperationConsole; text: ConsoleText } | null = null;
      const say = () => {
        const { data, at, failure } = poller.part();
        onChange({ lines: data?.lines ?? [], asOf: at, failure });
      };
      const poller = createPoller<ConsoleText>({
        async read(signal) {
          const since = last === null ? '' : sinceOf(last.answer);
          const answer = await http.json(name, `${url(host)}${since}`, check, signal);
          // Given up since: the next question goes on from the same place.
          signal.throwIfAborted();
          const text =
            last === null
              ? appendConsole(NO_CONSOLE, fromWholeLine(answer))
              : appendConsole(last.text, answer);
          last = { answer, text };
          return text;
        },
        periodMs: PERIOD_MS,
        // Every 5 s is for a log that moves, not for one that does not come.
        failingMs: RETRY_MS,
        clock,
        now,
        changed: say,
      });
      const one: Tail = {
        start: () => (isKnown(host) ? poller.start() : poller.stop()),
        stop: poller.stop,
        refresh: poller.refresh,
        drop() {
          poller.stop();
          last = null;
          if (poller.part() === NO_PART) return;
          poller.forget();
          say();
        },
      };
      tails.add(one);
      return () => {
        tails.delete(one);
        poller.stop();
      };
    },
    start: () => each((tail) => tail.start()),
    stop: () => each((tail) => tail.stop()),
    refresh: () => each((tail) => tail.refresh()),
    drop: () => each((tail) => tail.drop()),
  };
}
