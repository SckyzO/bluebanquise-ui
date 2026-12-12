// The Slurm nodes of `GET /webui/slurm/api/hosts`: why a node is out of production, and since when.
import type { SlurmHosts } from '../wire';

const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

/**
 * The sinfo `%H` time of a reason, in ms: `YYYY-MM-DDTHH:MM:SS` in the local time of the Slurm
 * server, read here as local time. null when Slurm gives none (empty) or the text is not that format.
 */
export function reasonTime(text: string): number | null {
  const m = TIME.exec(text);
  if (m === null) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  const at = new Date(year, month - 1, day, hour, minute, second);
  return Number.isNaN(at.getTime()) ? null : at.getTime();
}

/** The reason, the time of the reason and the partitions of each node, by name. */
export function fromSlurmHosts(
  answer: SlurmHosts
): Map<string, { reason: string; reasonAt: number | null; partitions: string[] }> {
  return new Map(
    answer.hosts.map((n) => [
      n.host,
      { reason: n.reason, reasonAt: reasonTime(n.reason_time), partitions: n.partitions },
    ])
  );
}
