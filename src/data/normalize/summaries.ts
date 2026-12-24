// Pack summaries: the state of each host in each pack, and the texts Operation and Slurm give a
// host.
import type { PackId, PowerState, SlurmState, SourceTile } from '../model';
import { isStale } from '../rules';
import type { PackState, SummaryV1 } from '../wire';
import { firstFailure, type Part } from './parts';

/** The first 404 of a read that had answered: Apache may give one while it reloads. */
const mayBeReload = ({ data, failure }: Part<unknown>): boolean =>
  data !== null && failure?.kind === 'absent' && failure.count < 2;

/**
 * Whether the site does not have the pack: its summary is a 404, from the first one if it never
 * answered, from the second in a row if it did.
 */
export const isAbsent = (summary: Part<SummaryV1>): boolean =>
  summary.failure?.kind === 'absent' && !mayBeReload(summary);

/**
 * The state of every host in every pack, keyed by host then by pack: the one that was asked,
 * whatever name its summary gives. Data older than 3 × the refresh period of its pack is unknown;
 * a host a pack does not list has no key for it.
 */
export function fromSummaries(
  parts: Record<PackId, Part<SummaryV1>>,
  now: number
): Map<string, Record<string, PackState>> {
  const states = new Map<string, Record<string, PackState>>();
  for (const [pack, { data }] of Object.entries(parts)) {
    if (data === null) continue;
    for (const [name, host] of Object.entries(data.hosts)) {
      let packs = states.get(name);
      if (packs === undefined) {
        packs = {};
        states.set(name, packs);
      }
      packs[pack] = isStale(host.as_of * 1000, data.refresh, now) ? 'unknown' : host.state;
    }
  }
  return states;
}

// The text of a host in Supervision's summary: "failed: a, b", "error not acknowledged",
// "maintenance", "never probed" or "ok" (bluebanquise-supervision-api contract_host).
const FAILED = 'failed: ';

/** What Supervision's text says of a host it finds in error. */
export function failuresOf(text: string): { failed: string[]; latched: boolean } {
  return {
    failed: text.startsWith(FAILED) ? text.slice(FAILED.length).split(', ') : [],
    latched: text === 'error not acknowledged',
  };
}

// Operation gives the power state as the text of a host: "on", "off", "BMC error: <why>", or
// "power state not read yet" (bluebanquise_operation, lib/common.py host_power).
export function powerOf(text: string | undefined): PowerState {
  if (text === 'on' || text === 'off') return text;
  if (text?.startsWith('BMC error') === true) return 'bmc';
  return 'unknown';
}

// Slurm gives the state of a node first in its text, its flags right after it: "mixed",
// "drained: [jdoe] DIMM swap", "down* (not responding): …" (bluebanquise_slurm, lib/common.py
// node_state, whose error and maintenance states are these).
const SLURM_ERROR = ['down', 'fail', 'failing', 'inval', 'invalid', 'error'];
const SLURM_MAINTENANCE = ['drain', 'drained', 'draining'];

export function slurmOf(text: string): SlurmState {
  const state = text.split(/[:\s]/, 1)[0];
  const base = state.replace(/[*~#%$@^!-]+$/, '').split('+')[0];
  if (state.endsWith('*') || SLURM_ERROR.includes(base)) return 'down';
  if (SLURM_MAINTENANCE.includes(base)) return 'drain';
  if (base === 'mixed') return 'mix';
  if (base === 'allocated' || base === 'completing') return 'alloc';
  // idle, and the states that take no CPU (reserved, planned, unknown…): the Slurm pack state
  // of the host still says what Slurm said.
  return 'idle';
}

/**
 * The tile of a pack, from its summary and its lists: unknown when one of them has a failure that
 * holds. A list never asked, as for a viewer, counts for nothing. Its age is the one of the pack's
 * data, never the time of the read, which is later and would make old data look fresh.
 */
export function packTile(summary: Part<SummaryV1>, lists: Part<unknown>[]): SourceTile {
  const { data } = summary;
  // Before the first summary, the 404 of a list would read as a pack that is not installed.
  const counted = lists.filter((l) => data !== null || l.failure?.kind !== 'absent');
  const failure = firstFailure([summary, ...counted].filter((part) => !mayBeReload(part)));
  if (data === null) {
    return { state: 'unknown', text: '', version: null, asOf: 0, refresh: null, failure };
  }
  return {
    state: failure === null ? data.cluster.state : 'unknown',
    text: data.cluster.text,
    version: data.version,
    asOf: data.as_of * 1000,
    refresh: data.refresh,
    failure,
  };
}
