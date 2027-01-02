// The store's claims and their rules: what a user takes, what they let go of, and when a claim
// ends. They read the claims as given: the caller keeps them and writes the entries they call for.
import { fold } from '../data/nodeset';
import type { PackState } from '../data/wire';
import { NO_FIELDS, type StoreEntry } from './entries';
import { StoreError } from './errors';

/** A claim (`c-`): the nodes one user took together. */
export interface StoreClaim {
  id: string;
  hosts: string[];
  by: string;
  /** Ms since 1970. */
  since: number;
}

/** The event of a release. Those of a take are `takeOf`'s. */
export const RELEASE = 'release';

/** The entry of a claim's event, with no id yet. */
export const claimEvent = (
  hosts: string[],
  action: string,
  text: string,
  by: string,
  at: number
): Omit<StoreEntry, 'id'> => ({
  kind: 'claim',
  hosts: [...hosts],
  action,
  text,
  ...NO_FIELDS,
  by,
  at,
});

// The claim of each host held, in one pass over the claims rather than one per host.
function holders(claims: readonly StoreClaim[]): Map<string, StoreClaim> {
  const by = new Map<string, StoreClaim>();
  for (const c of claims) for (const name of c.hosts) by.set(name, c);
  return by;
}

/**
 * Takes the hosts out of their claims, in place, and gives the claims that still hold a host. A
 * claim left with no host ends with no entry of its own: the take over or the release that emptied
 * it says so.
 */
export function leave(claims: StoreClaim[], hosts: readonly string[]): StoreClaim[] {
  const gone = new Set(hosts);
  for (const c of claims) c.hosts = c.hosts.filter((name) => !gone.has(name));
  return claims.filter((c) => c.hosts.length > 0);
}

/**
 * What the user takes of the hosts: those nobody holds, and with `takeOver` the other users' too,
 * each once, in the order given. The user's own hosts stay in their claim. The action is
 * `take over` when it takes a host from someone, else `take`; null when nothing is left to take.
 */
export function takeOf(
  claims: readonly StoreClaim[],
  hosts: readonly string[],
  user: string,
  takeOver: boolean
): { hosts: string[]; action: 'take' | 'take over' } | null {
  const held = holders(claims);
  const taken = [...new Set(hosts)].filter((name) => {
    const claim = held.get(name);
    return claim === undefined || (takeOver && claim.by !== user);
  });
  if (taken.length === 0) return null;
  const over = taken.some((name) => held.has(name));
  return { hosts: taken, action: over ? 'take over' : 'take' };
}

const isOrAre = (names: readonly string[]) => (names.length === 1 ? 'is' : 'are');

/**
 * The user's own hosts among these, each once, in the order given: what a release lets go of.
 * Throws, `conflict`, when the user holds none of them: nobody holds them, or others do.
 */
export function releaseOf(
  claims: readonly StoreClaim[],
  hosts: readonly string[],
  user: string
): string[] {
  const held = holders(claims);
  const names = [...new Set(hosts)];
  const mine = names.filter((name) => held.get(name)?.by === user);
  if (mine.length === 0) {
    const others = names.filter((name) => held.has(name));
    if (others.length === 0)
      throw new StoreError('conflict', `${fold(names)} ${isOrAre(names)} not assigned to anyone.`);
    const by = [...new Set(others.map((name) => held.get(name)!.by))];
    throw new StoreError(
      'conflict',
      `${fold(others)} ${isOrAre(others)} assigned to ${by.join(', ')}, not to ${user}.`
    );
  }
  return mine;
}

/** What the packs and the alerts say of a host, for `isClear`. */
export interface ClearFacts {
  /** What Supervision says, `unknown` when its data is stale; null on a site without Supervision. */
  supervision: PackState | null;
  /** `up`: idle, mixed or allocated, and it answers. null for a host that is not a Slurm node. */
  slurm: 'up' | 'out' | 'unknown' | null;
  /** An alert is on it: `holdsClaim` for the simulator, a pending one too for the server. */
  alerting: boolean;
}

/**
 * A host is clear when the packs that judge it vouch for it, fresh: Supervision probed it, its last
 * pass is not stale, and it is not in error or maintenance; a Slurm node is idle, mixed or allocated
 * and responds (no `*`), from a Slurm read that is not stale; and no alert fires on it, silenced,
 * inhibited or neither: a silence mutes the alert, not the problem, and Now keeps its item. A stale
 * Slurm holds its own nodes only. Operation does not count, as for the host page's production state:
 * a host powered off fails its SSH check, so Supervision says it.
 * The worker ends a claim once every host of it is clear.
 */
export function isClear({ supervision, slurm, alerting }: ClearFacts): boolean {
  // A host that neither pack knows is one nobody vouches for.
  if (alerting || (supervision === null && slurm === null)) return false;
  return (supervision ?? 'ok') === 'ok' && (slurm ?? 'up') === 'up';
}

/**
 * The claims that end: those whose every host is `clear`. One host clear is not enough: the claim
 * holds the nodes taken together.
 */
export function endedClaims(
  claims: readonly StoreClaim[],
  clear: (host: string) => boolean
): StoreClaim[] {
  return claims.filter((c) => c.hosts.every((name) => clear(name)));
}
