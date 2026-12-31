// The end of the claims whose nodes are back in production.
import { fold } from '../../src/data/nodeset';
import { claimEvent, endedClaims, isClear, type StoreClaim } from '../../src/store/claims';
import { PLAN_USER } from '../../src/store/plans';
import { auditLine } from '../auth/audit';
import { CommitUnknown } from '../db/database';
import type { Repository } from '../db/repository';
import type { Lease } from './lease';
import { clearFactsOf } from './reads';
import type { WorkerStep } from './worker';

/**
 * How long the nodes of a claim are clear, in a row, and how much later than the claim their data
 * is, ms. Somebody takes a node, then drains it: until the drain shows, it reads as in production.
 * And a Prometheus that has just restarted has no alert until it has judged its rules.
 */
export const CLAIM_SETTLE_MS = 120_000;
/**
 * Between two rounds in a row, at most: a round every 30 s, which may take 30 s and a tick more. A
 * round older than this ends nothing: the machine has slept.
 */
export const IN_A_ROW_MS = 90_000;

type Deps = {
  lease: Lease;
  repository: Pick<Repository, 'claims'>;
  /** The time of day, ms. */
  now(): number;
  audit(line: string): void;
};

export function createClaimStep({ lease, repository, now, audit }: Deps): WorkerStep {
  /** By claim, the first of the rounds in a row that found all its nodes clear. */
  let clearSince = new Map<string, number>();
  let lastRound = 0;
  let lastTerm = 0;

  function say({ hosts }: StoreClaim, result: 'ok' | 'failed', message: string): void {
    const line = { user: PLAN_USER, pack: 'bbui', action: 'claim.end', job: '' };
    audit(auditLine({ ...line, hosts: fold(hosts), result, message }));
  }

  /** Ends the claims that are still there as they were, and gives them. */
  const end = (due: readonly StoreClaim[], startedAt: number): Promise<StoreClaim[]> =>
    lease.asLeader(async (rows) => {
      if (now() - startedAt > IN_A_ROW_MS) return [];
      const ids = new Set(due.map(({ id }) => id));
      const ended = (await rows.claims()).filter(({ id }) => ids.has(id));
      if (ended.length === 0) return [];
      await rows.leaveClaims(
        ended.flatMap(({ hosts }) => hosts),
        ended
      );
      const at = now();
      for (const { hosts } of ended) {
        await rows.addEntry(claimEvent(hosts, 'ended', 'Back in production', PLAN_USER, at));
      }
      await rows.moveRevision();
      return ended;
    });

  return async (seen) => {
    // A source that does not answer may be the one that would hold the claim.
    if (seen === null) {
      clearSince = new Map();
      return;
    }
    const { startedAt } = seen;
    // The ticks between two rounds bring nothing new.
    if (startedAt === lastRound) return;
    const term = lease.term();
    // Another server may have seen, in between, a node that is not clear.
    const isInARow = term === lastTerm && Math.abs(startedAt - lastRound) <= IN_A_ROW_MS;
    const before = isInARow ? clearSince : new Map<string, number>();
    lastTerm = term;
    lastRound = startedAt;
    // Until the claims are read, nobody has looked at them in this round.
    clearSince = new Map();

    const factsOf = clearFactsOf(seen);
    const clear = endedClaims(await repository.claims(), (host) => {
      const facts = factsOf(host);
      return facts !== null && isClear(facts);
    });
    clearSince = new Map(clear.map(({ id }) => [id, before.get(id) ?? startedAt]));
    const due = clear.filter(
      ({ id, hosts, since }) =>
        startedAt - clearSince.get(id)! >= CLAIM_SETTLE_MS &&
        hosts.every((host) => seen.dataAt(host) >= since + CLAIM_SETTLE_MS)
    );
    if (due.length === 0) return;
    try {
      for (const claim of await end(due, startedAt)) say(claim, 'ok', claim.id);
    } catch (error) {
      if (error instanceof CommitUnknown) {
        for (const claim of due) {
          say(claim, 'failed', `${claim.id}, not confirmed, it may have been saved`);
        }
      }
      throw error;
    }
  };
}
