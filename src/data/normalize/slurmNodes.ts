// The Slurm nodes of `GET /webui/slurm/api/hosts`: why a node is out of production, and since when,
// with the jobs of the pack, which know what Slurm has written over.
import { fromWallClock } from '../day';
import type { ActionJob, Host } from '../model';
import type { SlurmHosts } from '../wire';
import { isDraining, isDrainSilent, isOnlySilent, slurmOf } from './summaries';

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
// Slurm 23.11 and later: what it adds to the reason of a node it loses (set_node_reason,
// slurmctld/node_mgr.c). It gives the reason a new time as well, and keeps both once the node answers.
const LOST = ` : ${NOT_RESPONDING}`;

/** The reason somebody gave, without what Slurm adds when it loses the node. */
export const ownReason = (reason: string): string =>
  reason.endsWith(LOST) ? reason.slice(0, -LOST.length) : reason;

/** The drains of the Slurm pack that worked, by node, the newest first. */
export type Drains = ReadonlyMap<string, { reason: string; at: number }[]>;

/** `actions` are the jobs of the packs, newest first. The reason is as Slurm stores it. */
export function drainsOf(actions: readonly ActionJob[]): Drains {
  const drains = new Map<string, { reason: string; at: number }[]>();
  for (const { pack, action, hosts, by, reason, ended, results } of actions) {
    if (pack !== 'slurm' || action !== 'drain' || ended === null) continue;
    for (const host of hosts) {
      if (results[host]?.ok !== true) continue;
      const drain = { reason: `[${by}] ${reason}`, at: ended };
      const others = drains.get(host);
      if (others === undefined) drains.set(host, [drain]);
      else others.push(drain);
    }
  }
  return drains;
}

type Listed = { reason: string; reasonAt: number | null };
type Why = Pick<Host, 'slurmReason' | 'slurmReasonAt'>;

const NO_WHY: Why = { slurmReason: '', slurmReasonAt: null };

/**
 * Why Slurm keeps the node out, and since when, without what it adds when it loses the node. It
 * writes the time of the loss over the one of the drain, which the job of that drain still has: with
 * no such job, no time is better than the wrong one.
 */
function whyOf(
  text: string,
  { reason, reasonAt }: Listed,
  drains: { reason: string; at: number }[]
) {
  // Slurm keeps the reason of a drain that is over: it is not why a node in production is silent.
  if (isOnlySilent(text)) return NO_WHY;
  const own = ownReason(reason);
  if (own === reason) return { slurmReason: reason, slurmReasonAt: reasonAt };
  // Drained no more, the node is out since Slurm lost it.
  if (slurmOf(text) === 'down') return { slurmReason: NOT_RESPONDING, slurmReasonAt: reasonAt };
  return { slurmReason: own, slurmReasonAt: drains.find((d) => d.reason === own)?.at ?? null };
}

type SlurmNode = Why & Pick<Host, 'slurm' | 'draining' | 'notResponding'>;

/**
 * What Slurm says of a node: its text in the summary, its line in the list, and its drains. A host
 * that the summary does not list has no text: it is not a Slurm node.
 */
export function slurmNodeOf(
  host: string,
  text: string | undefined,
  listed: Listed | undefined,
  drains: Drains
): SlurmNode {
  if (text === undefined) return { slurm: null, draining: false, notResponding: false, ...NO_WHY };
  return {
    slurm: slurmOf(text),
    draining: isDraining(text),
    notResponding: isDrainSilent(text),
    ...(listed === undefined ? NO_WHY : whyOf(text, listed, drains.get(host) ?? [])),
  };
}
