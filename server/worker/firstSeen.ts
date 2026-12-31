// Keeps when the signals with no time of their own were first seen, as the open pages do: with no page
// open, a failure is dated all the same, and one that is over does not date the next one.
import type { Snapshot } from '../../src/data/model';
import { endedKeys, untimedKeys } from '../../src/data/signals';
import { isFirstSeenKey } from '../../src/data/validate';
import { firstSeenChange } from '../../src/store/firstSeen';
import type { FirstSeen, Repository } from '../db/repository';
import { IN_A_ROW_MS } from './claims';
import type { Lease } from './lease';
import type { Seen } from './reads';
import type { WorkerStep } from './worker';

/** How long the packs' lists are left alone after they were asked for: as a page does. */
const LISTS_EVERY_MS = 2 * 60_000;
/**
 * And how many times what they took, answer or not: the next tick waits for them, and with it the
 * plans, a tenth of the time at most.
 */
const LISTS_REST = 10;
/** How often every key is sent again: the store drops one that nobody has sent for a day. */
const RESEND_MS = 10 * 60_000;

type Deps = {
  lease: Pick<Lease, 'asLeader' | 'term'>;
  repository: Pick<Repository, 'firstSeen'>;
  /** Why the account of the packs cannot be used, null while it can. An operator alone reads the lists. */
  fault(): unknown;
  /** The time of day, ms. */
  now(): number;
  log(line: string): void;
  stop: AbortSignal;
};

/** What the step remembers, for as long as this server keeps the lease. */
type Memory = {
  /** `Seen.unwell` at the last report, null once a round had another. */
  unwell: string | null;
  /** The keys that looked over in the summaries, and that the lists did not end. */
  looked: ReadonlySet<string>;
  /** When the lists were asked for, and when every key was last sent, ms. */
  askedAt: number;
  sentAt: number;
  /** How long the lists are left alone since `askedAt`, ms. */
  restMs: number;
  /** Whether Slurm had been read again before its list, the last time. */
  isMissed: boolean;
};
const NOTHING_YET: Memory = {
  unwell: null,
  looked: new Set(),
  askedAt: -Infinity,
  sentAt: -Infinity,
  restMs: LISTS_EVERY_MS,
  isMissed: false,
};

/** The snapshot with the keys that the store holds, as `signals.ts` reads them. */
const withKeys = (snapshot: Seen['snapshot'], held: FirstSeen) => ({
  ...snapshot,
  board: { firstSeen: new Map([...held].map(([key, { at }]) => [key, at])) },
});

/**
 * The keys whose failure looks over in the summaries alone. Those do not say what a pass could not
 * check, nor whether an error is latched behind another: the lists have the last word.
 */
function maybeEnded({ snapshot }: Seen, held: FirstSeen): string[] {
  // As if the list had just been read, or none of a host with another failure would be there.
  const supervisionHosts = { asOf: snapshot.now, failure: null };
  const reads: Snapshot['reads'] = { ...snapshot.reads, supervisionHosts };
  return endedKeys(withKeys({ ...snapshot, reads }, held)).map(({ key }) => key);
}

/** The keys as the database keeps them: one that it changed would look new every time. */
const storable = (keys: readonly string[]): string[] =>
  keys.map((key) => key.toWellFormed()).filter((key) => isFirstSeenKey(key) && !key.includes('\0'));

export function createFirstSeenStep(deps: Deps): WorkerStep {
  const { lease, repository, fault, now, log, stop } = deps;
  let memory = NOTHING_YET;
  let lastRound = 0;
  let lastTerm = 0;
  let isLogged = false;

  /** Whether `ms` have passed. A clock that was set back does not tell. */
  const isPast = (at: number, ms: number) => Math.abs(now() - at) >= ms;

  return async (seen) => {
    // The ticks between two rounds bring nothing new.
    if (seen === null || seen.startedAt === lastRound) return;
    lastRound = seen.startedAt;
    if (lease.term() !== lastTerm) memory = NOTHING_YET;
    lastTerm = lease.term();
    // Kept for when the lists have rested: a failure can come back the same by then, and a page have
    // forgotten its key meanwhile.
    if (seen.unwell !== memory.unwell) memory = { ...memory, unwell: null };
    // An account that cannot be used is tried now and then: no other call may see that it can be again.
    const isRefused = fault() !== null;
    if (!isPast(memory.askedAt, isRefused ? RESEND_MS : memory.restMs)) return;

    const held = await repository.firstSeen();
    if (seen.unwell === '' && held.size === 0 && !isRefused) {
      isLogged = false;
      return;
    }
    const isResend = isPast(memory.sentAt, RESEND_MS);
    const maybe = maybeEnded(seen, held);
    // The lists are long: they are read only for what they can change.
    const isDue =
      isResend || seen.unwell !== memory.unwell || maybe.some((key) => !memory.looked.has(key));
    if (!isDue) return;

    const { askedAt, isMissed } = memory;
    const startedAt = now();
    const listed = await seen.withLists();
    // The machine can have slept meanwhile, or its clock have moved: the rest has an end.
    const tookMs = now() - startedAt;
    const restMs = Math.min(RESEND_MS, Math.max(LISTS_EVERY_MS, LISTS_REST * tookMs));
    memory = { ...memory, askedAt: startedAt, restMs };
    if (listed === null) {
      // Slurm was read again meanwhile: the next round has what it says now. Twice in a row, the steps
      // before this one are long, and the packs at work: they are left alone.
      memory = { ...memory, isMissed: true, askedAt: isMissed ? memory.askedAt : askedAt };
      return;
    }
    if ('silent' in listed) {
      // The client of the packs has a line for the account.
      if (!isLogged && fault() === null && !stop.aborted) {
        isLogged = true;
        log(`the worker cannot keep when failures began: ${listed.silent}`);
      }
      return;
    }
    if (isLogged) log('the worker keeps when failures began again');
    isLogged = false;

    const snapshot = withKeys(listed, held);
    const keys = storable(untimedKeys(snapshot));
    const ended = endedKeys(snapshot);
    const isWritten = await lease.asLeader(async (rows) => {
      const time = now();
      // The machine has slept: what the packs said is too old.
      if (Math.abs(time - seen.startedAt) > IN_A_ROW_MS) return false;
      const { gone, fresh, kept } = firstSeenChange(await rows.firstSeen(), keys, ended, time);
      await rows.dropFirstSeen(gone);
      const at = Math.min(listed.now, time);
      await rows.sendFirstSeen(isResend ? [...fresh, ...kept] : fresh, at, time);
      if (gone.length > 0 || fresh.length > 0) await rows.moveRevision();
      return true;
    });
    if (!isWritten) return;
    const over = new Set(ended.map(({ key }) => key));
    memory = {
      ...memory,
      unwell: seen.unwell,
      looked: new Set(maybe.filter((key) => !over.has(key))),
      sentAt: isResend ? now() : memory.sentAt,
      isMissed: false,
    };
  };
}
