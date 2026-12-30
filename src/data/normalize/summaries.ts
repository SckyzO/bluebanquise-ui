// Pack summaries: the state of each host in each pack, and the texts Operation and Slurm give a
// host.
import type { PackId, PowerState, SlurmState, Snapshot, SourceTile } from '../model';
import { isStale } from '../rules';
import type { PackState, SummaryV1 } from '../wire';
import { firstFailure, type Part } from './parts';

/**
 * Whether the site does not have the pack: its summary is a 404. One that comes after an answer is
 * there from the second in a row only (`confirmAbsent`, live/poller.ts).
 */
export const isAbsent = (summary: Part<SummaryV1>): boolean => summary.failure?.kind === 'absent';

/**
 * The state of every host in every pack, keyed by host then by pack: the one that was asked,
 * whatever name its summary gives. Data older than 3 × the refresh period of its pack is unknown;
 * a host a pack does not list has no key for it. `judgedAt` has the packs whose data is judged at
 * another time than `now`.
 */
export function fromSummaries(
  parts: Record<PackId, Part<SummaryV1>>,
  now: number,
  judgedAt: ReadonlyMap<string, number> = new Map()
): Map<string, Record<string, PackState>> {
  const states = new Map<string, Record<string, PackState>>();
  for (const [pack, { data }] of Object.entries(parts)) {
    if (data === null) continue;
    const at = judgedAt.get(pack) ?? now;
    for (const [name, host] of Object.entries(data.hosts)) {
      let packs = states.get(name);
      if (packs === undefined) {
        packs = {};
        states.set(name, packs);
      }
      packs[pack] = isStale(host.as_of * 1000, data.refresh, at) ? 'unknown' : host.state;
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

/** Whether Supervision's text says that no pass has reached the host yet. */
export const isNeverProbed = (text: string | undefined): boolean => text === 'never probed';

// Operation gives the power state as the text of a host: "on", "off", "BMC error: <why>", or
// "power state not read yet" (bluebanquise_operation, lib/common.py host_power).
export function powerOf(text: string | undefined): PowerState {
  if (text === 'on' || text === 'off') return text;
  if (text?.startsWith('BMC error') === true) return 'bmc';
  return 'unknown';
}

// What the summary of the Slurm pack says when its worker cannot read Slurm: a 200 with the states it
// read last (bluebanquise_slurm).
const SLURM_NOT_READ = 'Slurm not read: ';

/** Whether the text of the Slurm pack says that it cannot read Slurm. */
export const isSlurmNotRead = (text: string): boolean => text.startsWith(SLURM_NOT_READ);

// Slurm gives the state of a node first in its text, its flags right after it: "mixed",
// "drained: [jdoe] DIMM swap", "down* (not responding): …" (bluebanquise_slurm, lib/common.py
// node_state, whose error and maintenance states are these).
const SLURM_ERROR = ['down', 'fail', 'failing', 'inval', 'invalid', 'error'];
const SLURM_MAINTENANCE = ['drain', 'drained', 'draining'];

/** The state a node's text starts with, as Slurm writes it, then without its flags. */
function slurmWord(text: string): { state: string; base: string } {
  const state = text.split(/[:\s]/, 1)[0];
  return { state, base: state.replace(/[*~#%$@^!-]+$/, '').split('+')[0] };
}

/** Slurm hears nothing from the node: sinfo ends its state with `*`. */
const isSilent = (state: string) => state.endsWith('*');

/** The state that the text alone gives: `slurmNodeOf` tells a node just resumed from one that is down. */
export function slurmOf(text: string): Exclude<SlurmState, 'resuming'> {
  const { state, base } = slurmWord(text);
  if (SLURM_ERROR.includes(base)) return 'down';
  // Someone drained it: it stays so when it stops answering, though Slurm marks it down as well.
  if (SLURM_MAINTENANCE.includes(base)) return 'drain';
  if (isSilent(state)) return 'down';
  if (base === 'mixed') return 'mix';
  if (base === 'allocated' || base === 'completing') return 'alloc';
  // idle, and the states that take no CPU (reserved, planned, unknown…): the Slurm pack state
  // of the host still says what Slurm said.
  return 'idle';
}

/**
 * Whether Slurm says that the node reboots, or will: "reboot", "reboot*" or "reboot^". It then says
 * nothing of a drain, or of a node that is down (node_state_string, common/slurm_protocol_defs.c).
 */
export const isRebooting = (text: string): boolean => slurmWord(text).base === 'reboot';

/**
 * Whether Slurm refuses the node as it registered: less memory or fewer CPUs than its configuration
 * says. Slurm alone gives this state. It keeps the drain, writes its own reason over the one there
 * was, and says "inval" before anything else.
 */
export const isRefused = (text: string): boolean =>
  ['inval', 'invalid'].includes(slurmWord(text).base);

/** Whether jobs still run on a drained node: Slurm says "draining" until the last one ends. */
export const isDraining = (text: string): boolean =>
  slurmOf(text) === 'drain' && slurmWord(text).base === 'draining';

/** Whether Slurm hears nothing from a node it drains: "drained* (not responding)". */
export const isDrainSilent = (text: string): boolean =>
  slurmOf(text) === 'drain' && isSilent(slurmWord(text).state);

/** Whether Slurm hears nothing from a node that is down: "down* (not responding)". */
export const isDownSilent = (text: string): boolean =>
  slurmOf(text) === 'down' && isSilent(slurmWord(text).state);

/** Whether a node is down for BBUI since it does not answer, and for nothing else: "idle*". */
export const isOnlySilent = (text: string): boolean =>
  slurmOf(text) === 'down' && !SLURM_ERROR.includes(slurmWord(text).base);

/**
 * The jobs that the text of Slurm's summary counts: "3 ok, 0/352 CPUs allocated, 1 running, 0
 * pending jobs" (bluebanquise_slurm). null for any other text.
 */
export function jobCountsOf(text: string): Snapshot['jobCounts'] {
  const match = /(\d+) running, (\d+) pending jobs$/.exec(text);
  return match === null ? null : { running: Number(match[1]), pending: Number(match[2]) };
}

/**
 * What a pack says, from its summary and its lists, with the failure that holds and began first. A
 * list never asked, as for a viewer, counts for nothing. Its age is the one of the pack's data,
 * never the time of the read, which is later and would make old data look fresh. `judgedAt` is the
 * one of `fromSummaries` for this pack.
 */
export function packTile(
  summary: Part<SummaryV1>,
  lists: Part<unknown>[],
  judgedAt?: number
): SourceTile {
  const { data } = summary;
  // Before the first summary, the 404 of a list would read as a pack that is not installed.
  const counted = lists.filter((l) => data !== null || l.failure?.kind !== 'absent');
  const failure = firstFailure([summary, ...counted]);
  if (data === null) {
    return { text: '', version: null, asOf: 0, refresh: null, failure };
  }
  return {
    text: data.cluster.text,
    version: data.version,
    asOf: data.as_of * 1000,
    refresh: data.refresh,
    failure,
    ...(judgedAt !== undefined && { judgedAt }),
  };
}
