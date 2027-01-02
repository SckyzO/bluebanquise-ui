// What a finished pack job did: which nodes failed and why, which are done, and the same in words.
import type { ActionJob } from './model';

/**
 * Whether a pack ended the job with no result for any node. The worker restarted while it ran, the
 * command failed before it wrote one, or the worker refused the request: `message` says which. Some
 * of the nodes may have been done, so they are not said to have failed.
 */
export const hasNoResult = (job: ActionJob): boolean =>
  job.state === 'failed' && Object.keys(job.results).length === 0;

// A pack that says success has done every node, one it gives no result of included.
const isDone = (job: ActionJob, host: string): boolean =>
  job.results[host]?.ok ?? job.state === 'success';

/** The nodes of a finished job that failed; for a job with no result, all of them. */
export const failedHosts = (job: ActionJob): string[] => job.hosts.filter((h) => !isDone(job, h));

export const doneHosts = (job: ActionJob): string[] => job.hosts.filter((h) => isDone(job, h));

/** The nodes that failed for the same reason. */
export interface Failure {
  /** The words of the pack, cut where they name the node: one part when they do not. */
  reason: string[];
  hosts: string[];
}

/** Why a node of a finished job failed: the words of its pack, or that it gave none. */
export function reasonOf(job: ActionJob, host: string): string {
  const result = job.results[host];
  if (result === undefined) return 'The job ended with no result for this node.';
  return result.detail === '' ? 'The pack gave no reason.' : result.detail;
}

/** `text` cut at each place where it says `name`, as a whole word. */
function cutAt(name: string, text: string): string[] {
  // Most reasons name no node, and a whole cluster can fail.
  if (!text.includes(name)) return [text];
  const written = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.split(new RegExp(`(?<![\\w-])${written}(?![\\w-])`));
}

/**
 * The nodes that failed, with why, one group per reason, the one of the most nodes first. Slurm
 * writes the name of the node in its reason: the name is taken out, or each node would have a reason
 * of its own.
 */
export function byReason(failed: readonly { host: string; reason: string }[]): Failure[] {
  const groups = new Map<string, Failure & { first: string }>();
  for (const { host, reason: text } of failed) {
    const reason = cutAt(host, text);
    const key = JSON.stringify(reason);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { reason, hosts: [host], first: text });
    else group.hosts.push(host);
  }
  return [...groups.values()]
    .map(({ reason, hosts, first }) => ({ reason: hosts.length === 1 ? [first] : reason, hosts }))
    .sort((a, b) => b.hosts.length - a.hosts.length);
}

/** "44 of 147 nodes failed", "32 nodes done", "c017 failed", "no result for the 60 nodes". */
export function tallyOf(job: ActionJob): string {
  const total = job.hosts.length;
  const failed = failedHosts(job).length;
  if (hasNoResult(job)) return `no result for ${total === 1 ? job.hosts[0] : `the ${total} nodes`}`;
  if (total === 1) return `${job.hosts[0]} ${failed === 0 ? 'done' : 'failed'}`;
  if (failed === 0) return `${total} nodes done`;
  return failed === total ? `all ${total} nodes failed` : `${failed} of ${total} nodes failed`;
}
