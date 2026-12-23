// Pack summaries: the state of each host in each pack, and the texts Operation and Slurm give a
// host.
import type { PowerState, SlurmState, SourceTile } from '../model';
import { isStale } from '../rules';
import type { PackState, SummaryV1 } from '../wire';
import type { Part } from './parts';

/**
 * The state of every host in every pack, keyed by host then by pack name. Data older than 3 ×
 * the refresh period of its pack is unknown; a host a pack does not list has no key for it.
 */
export function fromSummaries(
  sums: SummaryV1[],
  now: number
): Map<string, Record<string, PackState>> {
  const states = new Map<string, Record<string, PackState>>();
  for (const summary of sums) {
    for (const [name, host] of Object.entries(summary.hosts)) {
      let packs = states.get(name);
      if (packs === undefined) {
        packs = {};
        states.set(name, packs);
      }
      packs[summary.pack] = isStale(host.as_of * 1000, summary.refresh, now)
        ? 'unknown'
        : host.state;
    }
  }
  return states;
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
 * The tile of a pack. Its age is the one of the pack's data, never the time of the read, which is
 * later and would make old data look fresh.
 */
export function packTile({ data, failure }: Part<SummaryV1>): SourceTile {
  if (data === null) return { state: 'unknown', text: '', version: null, asOf: 0, refresh: 0 };
  return {
    state: failure === null ? data.cluster.state : 'unknown',
    text: data.cluster.text,
    version: data.version,
    asOf: data.as_of * 1000,
    refresh: data.refresh,
  };
}
