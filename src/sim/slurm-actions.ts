// The drain and resume actions of the Slurm pack API (bluebanquise-slurm-api, bluebanquise-slurm-node
// of the pack).
import { fold } from '../data/nodeset';
import { drainReasonMax, validateReason } from '../data/validate';
import { audit, startJob } from './jobs';
import { host, type SimHost, type World } from './world';

// The pack worker runs its wrapper node by node: the time one node takes.
const STEP_MS = 160;

// What the pack API checks before it starts a job: a user, known Slurm nodes, and no running job
// on one of them. Nothing changes when it throws, except the AUDIT line of a busy node, which
// the pack writes.
function checked(w: World, hosts: string[], user: string): string[] {
  if (user.trim() === '') throw new Error('An action needs a user.');
  if (hosts.length === 0) throw new Error('An action needs a host.');
  const list = [...new Set(hosts)];
  for (const name of list) {
    if (host(w, name).slurm === null) throw new Error(`${name} is not a Slurm node`);
  }
  return list;
}

function refuseIfBusy(w: World, list: string[], action: string, user: string): void {
  const busy = list.filter((name) =>
    w.actions.some((j) => j.pack === 'slurm' && j.state === 'running' && j.hosts.includes(name))
  );
  if (busy.length === 0) return;
  const message = `Already in a running job, wait for its end: ${fold(busy)}`;
  audit(w, { user, pack: 'slurm', action, hosts: list, result: 'failed', job: '', message });
  throw new Error(message);
}

function launch(
  w: World,
  action: 'drain' | 'resume',
  list: string[],
  user: string,
  reason: string | undefined,
  perHost: (h: SimHost) => string
) {
  refuseIfBusy(w, list, action, user);
  const job = startJob(w, {
    pack: 'slurm',
    action,
    hosts: list,
    by: user,
    reason,
    stepMs: STEP_MS,
    parallel: 1,
    perHost: (h) => ({ ok: true, detail: perHost(h) }),
  });
  audit(w, {
    user,
    pack: 'slurm',
    action,
    hosts: list,
    result: 'ok',
    job: job.id,
    message: `Job ${job.id}${reason === undefined ? '' : `, reason: ${reason}`}`,
  });
  return job;
}

/**
 * Drains the nodes, one every 160 ms; Slurm stores the reason as `[<user>] <reason>`. A node with
 * jobs is draining until the last one ends.
 */
export function drain(w: World, hosts: string[], reason: string, user: string) {
  const list = checked(w, hosts, user);
  const error = validateReason(reason, drainReasonMax(user), { noLeadingDash: true });
  if (error !== null) throw new Error(error);
  const text = reason.trim();
  return launch(w, 'drain', list, user, text, (h) => {
    Object.assign(h.slurm!, { drain: true, reason: `[${user}] ${text}` });
    return `${h.inv.name} drained`;
  });
}

/** Puts the nodes back in production, one every 160 ms: scontrol State=RESUME ends drain and down. */
export function resume(w: World, hosts: string[], user: string) {
  const list = checked(w, hosts, user);
  return launch(w, 'resume', list, user, undefined, (h) => {
    Object.assign(h.slurm!, { drain: false, down: false, reason: '' });
    return `${h.inv.name} resumed`;
  });
}
