// BlueBanquise state rules, from the pack READMEs (federator, operation, slurm). Pure functions.
import type { PowerState, SlurmState } from './model';
import type { PackState } from './wire';

// Federated priority: the map shows the most important state given by the packs.
const PRIORITY: Record<PackState, number> = { ok: 1, unknown: 2, error: 3, maintenance: 4 };

/** Data older than 3 × the refresh period of its pack turns grey. Times in ms, refresh in s. */
export function isStale(asOf: number, refresh: number, now: number): boolean {
  return now - asOf > 3 * refresh * 1000;
}

/** Operation: a host powered off is not an error, only a BMC that does not answer is. */
export function powerPackState(p: PowerState, stale: boolean): PackState {
  if (stale) return 'unknown';
  if (p === 'bmc') return 'error';
  if (p === 'unknown') return 'unknown';
  return 'ok';
}

/**
 * Slurm: drained or draining is maintenance, down is error, and so is a node that does not answer yet;
 * null for a host that is not a node.
 */
export function slurmPackState(s: SlurmState | null, stale: boolean): PackState | null {
  if (s === null) return null;
  if (stale) return 'unknown';
  if (s === 'down' || s === 'resuming') return 'error';
  if (s === 'drain') return 'maintenance';
  return 'ok';
}

/**
 * maintenance > error > unknown > ok. A pack with no opinion (null) does not count; a host no
 * pack knows is unknown.
 */
export function fedState(states: (PackState | null)[]): PackState {
  let worst: PackState | null = null;
  for (const state of states) {
    if (state !== null && (worst === null || PRIORITY[state] > PRIORITY[worst])) worst = state;
  }
  return worst ?? 'unknown';
}

/**
 * Maintenance wins the federated state, so an error under it would not show: flag it when a pack
 * says error or Supervision holds a latched error.
 */
export function hasHiddenError(
  fed: PackState,
  states: (PackState | null)[],
  latched: boolean
): boolean {
  return fed === 'maintenance' && (latched || states.includes('error'));
}

/** Whether the pack runs a probe over SSH, on the host itself, and not on the management host. */
export const runsOverSsh = (probe: string) => probe.startsWith('ssh_');

/**
 * Whether an on-fail command drains the host's Slurm node: with scontrol, or with the command of the
 * Slurm pack, which Supervision's README gives since the packs of `user_interface`.
 */
export const drainsNode = (command: string) =>
  /\bscontrol\b.*\bstate=["']?drain/i.test(command) ||
  /\bbluebanquise-slurm-node["']?\s+drain\s/.test(command);
