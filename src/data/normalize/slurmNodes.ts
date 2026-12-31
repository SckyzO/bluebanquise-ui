// The Slurm nodes of `GET /webui/slurm/api/hosts`: why a node is out of production, and since when,
// with the jobs of the pack, which know what Slurm has written over.
import { fromWallClock } from '../day';
import type { ActionJob, Host } from '../model';
import type { SlurmHosts, SummaryV1 } from '../wire';
import {
  isDownSilent,
  isDraining,
  isDrainSilent,
  isInvalid,
  isOnlySilent,
  isRebooting,
  slurmOf,
} from './summaries';

const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

/**
 * The sinfo `%H` time of a reason, in ms: `YYYY-MM-DDTHH:MM:SS` in the local time of the Slurm
 * server, whose zone is `timeZone`, null for the browser's own. null when Slurm gives none (empty)
 * or the text is not that format.
 */
export function reasonTime(text: string, timeZone: string | null): number | null {
  const m = TIME.exec(text);
  if (m === null) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  return fromWallClock(Date.UTC(year, month - 1, day, hour, minute, second), timeZone ?? undefined);
}

/** The reason, the time of the reason and the partitions of each node, by name. */
export function fromSlurmHosts(
  answer: SlurmHosts,
  timeZone: string | null
): Map<string, { reason: string; reasonAt: number | null; partitions: string[] }> {
  return new Map(
    answer.hosts.map((n) => [
      n.host,
      { reason: n.reason, reasonAt: reasonTime(n.reason_time, timeZone), partitions: n.partitions },
    ])
  );
}

const NOT_RESPONDING = 'Not responding';
// What Slurm adds to the reason of a drained node: when it loses it (23.11 and later), and when it
// comes back from a reboot (set_node_reason, slurmctld/node_mgr.c). It gives the reason a new time as
// well, and keeps both.
const LOST = ` : ${NOT_RESPONDING}`;
const ADDED = [LOST, ' : reboot complete'];

/** The reason somebody gave, without what Slurm adds when it loses the node, or when it rebooted. */
export function ownReason(reason: string): string {
  const added = ADDED.find((text) => reason.endsWith(text));
  return added === undefined ? reason : ownReason(reason.slice(0, -added.length));
}

/** What the jobs of the Slurm pack did to a node. */
interface Changes {
  /** The drains that worked, the newest first. The reason is as Slurm stores it. */
  drains: { reason: string; at: number }[];
  /** When the node was resumed, null when it never was, or was drained since. */
  resumedAt: number | null;
}

export type SlurmChanges = ReadonlyMap<string, Changes>;

const NO_CHANGES: Changes = { drains: [], resumedAt: null };

/**
 * `actions` are the jobs of the packs, newest first. A resume that still runs counts: a real pack
 * gives the result of each node at the end of the job only.
 */
export function slurmChangesOf(actions: readonly ActionJob[]): SlurmChanges {
  const changes = new Map<string, Changes>();
  for (const { pack, action, hosts, by, reason, started, ended, results } of actions) {
    if (pack !== 'slurm' || (ended === null && action !== 'resume')) continue;
    const at = ended ?? started;
    for (const host of hosts) {
      const worked = results[host]?.ok ?? ended === null;
      if (!worked) continue;
      const known = changes.get(host);
      if (action === 'drain') {
        const drain = { reason: `[${by}] ${reason}`, at };
        if (known === undefined) changes.set(host, { drains: [drain], resumedAt: null });
        else known.drains.push(drain);
      } else if (action === 'resume' && known === undefined) {
        changes.set(host, { drains: [], resumedAt: at });
      }
    }
  }
  return changes;
}

// slurm.conf SlurmdTimeout, 300 s by default: a node still silent by then is down for Slurm too.
const RESUMING_MS = 300_000;

/**
 * Whether a node that does not answer was just resumed: Slurm waits for its slurmd to register, and
 * says until then that the node is not responding. `asOf` is the time of the data, by the clock that
 * dates the jobs too.
 */
const isResuming = (text: string, asOf: number, { resumedAt }: Changes): boolean =>
  isOnlySilent(text) && resumedAt !== null && asOf - resumedAt <= RESUMING_MS;

type Listed = { reason: string; reasonAt: number | null };
type Why = Pick<Host, 'slurmReason' | 'slurmReasonAt'>;

const NO_WHY: Why = { slurmReason: '', slurmReasonAt: null };

/**
 * Why Slurm keeps the node out, and since when: for a drain, without what it adds to the reason. It
 * writes the time of the loss, or of the reboot, over the one of the drain, which the job of that
 * drain still has: with no such job, no time is better than the wrong one.
 */
function whyOf(text: string, { reason, reasonAt }: Listed, { drains }: Changes) {
  // Slurm keeps the reason of a drain that is over: it is not why a node in production is silent.
  if (isOnlySilent(text)) return NO_WHY;
  const own = ownReason(reason);
  const isDown = slurmOf(text) === 'down';
  // It adds each text once: with the reboot added since, only the state says that the node is lost.
  const isLost =
    reason.endsWith(LOST) || (isDownSilent(text) && reason.slice(own.length).includes(LOST));
  // Drained no more, the node is out since Slurm lost it.
  if (isDown && isLost) return { slurmReason: NOT_RESPONDING, slurmReasonAt: reasonAt };
  if (isDown || own === reason) return { slurmReason: reason, slurmReasonAt: reasonAt };
  return { slurmReason: own, slurmReasonAt: drains.find((d) => d.reason === own)?.at ?? null };
}

type SlurmNode = Why & Pick<Host, 'slurm' | 'draining' | 'notResponding'>;

/**
 * What Slurm says of a node: what the summary has of it, its line in the list, and what the pack's
 * jobs did to it. A host that the summary does not list is not a Slurm node.
 */
export function slurmNodeOf(
  host: string,
  said: Pick<SummaryV1['hosts'][string], 'text' | 'as_of'> | undefined,
  listed: Listed | undefined,
  changes: SlurmChanges
): SlurmNode {
  if (said === undefined) return { slurm: null, draining: false, notResponding: false, ...NO_WHY };
  const { text } = said;
  const own = changes.get(host) ?? NO_CHANGES;
  return {
    slurm: isResuming(text, said.as_of * 1000, own) ? 'resuming' : slurmOf(text),
    draining: isDraining(text),
    notResponding: isDrainSilent(text),
    ...(listed === undefined ? NO_WHY : whyOf(text, listed, own)),
  };
}

/**
 * Why Slurm has the node down, null when it does not. `silent`: it does not answer. `other`: somebody
 * or Slurm gave another reason, and the pack does not say which of the two. With no reason at all,
 * nobody did.
 */
export function downOf({
  slurm,
  slurmReason,
}: Pick<Host, 'slurm' | 'slurmReason'>): 'silent' | 'other' | null {
  if (slurm !== 'down') return null;
  return slurmReason === '' || slurmReason === NOT_RESPONDING ? 'silent' : 'other';
}

// The first reason that Slurm writes of a node it refuses (validate_node_specs in slurmctld/node_mgr.c,
// and the checks of interfaces/gres.c, up to 26.05).
const REFUSAL = new RegExp(
  `^(${[
    'Low (socket\\*core\\*thread count|CPUs|RealMemory|TmpDisk)',
    'CoreSpec differ',
    '\\S+ count (too low|reported lower than configured) \\(',
    '\\S+ type \\(.*\\) reported but not configured',
    '\\S+ (count|type) changed and jobs are using them',
    'Invalid GRES Links value',
    'Could not unpack gres data',
    'RestrictedCoresPerGPU[=:]',
    'Reported active features \\(',
    'Failed to (parse dynamic_conf nodeline|set topology)',
  ].join('|')})`
);

/** Whether Slurm wrote this reason, of a node that it refuses. */
export const isRefusal = (reason: string): boolean => REFUSAL.test(reason);

/**
 * Whether Slurm refused the node as it registered, with less memory or fewer CPUs than its
 * configuration says. It says "inval" until the node registers well. The node stays drained after
 * that, with the reason of Slurm over the one there was, or with none: it refuses some nodes with no
 * text, which clears the reason, and a person's drain has one.
 */
export const isRefused = (text: string, reason: string): boolean =>
  isInvalid(text) ||
  (slurmOf(text) === 'drain' && (reason === '' || isRefusal(reason))) ||
  (isRebooting(text) && isRefusal(reason));
