// The drain and resume actions of the Slurm pack API (bluebanquise-slurm-api, bluebanquise-slurm-node
// of the pack).
import { drainReasonMax, validateReason } from '../data/validate';
import { audit, refuseIfBusy, startJob } from './jobs';
import { waitForSlurmd } from './slurm';
import { host, type SimHost, type World } from './world';

// The pack worker runs its wrapper node by node: the time one node takes.
const STEP_MS = 160;

/**
 * What Slurm says of a resume it refuses (_valid_node_state_change, slurmctld/node_mgr.c). These
 * are the words of 25.11 and later: 22.05 to 25.05 say "Invalid node state specified".
 */
export const notDown = (name: string) =>
  `scontrol update NodeName=${name} State=RESUME failed: slurm_update error: Invalid node state transition`;

/** Whether Slurm takes a resume of the node: it is drained or down. */
export const resumable = (h: SimHost) => h.slurm!.drain || h.slurm!.down;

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

function launch(
  w: World,
  action: 'drain' | 'resume',
  list: string[],
  user: string,
  reason: string | undefined,
  perHost: (h: SimHost) => { ok: boolean; detail: string }
) {
  refuseIfBusy(w, 'slurm', action, list, user);
  const job = startJob(w, {
    pack: 'slurm',
    action,
    hosts: list,
    by: user,
    reason,
    stepMs: STEP_MS,
    parallel: 1,
    perHost,
  });
  audit(w, {
    user,
    pack: 'slurm',
    action,
    hosts: list,
    result: 'ok',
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
    Object.assign(h.slurm!, { drain: true, reason: `[${user}] ${text}`, reasonAt: w.now });
    // As the worker writes it: the host's name is in the detail too.
    return { ok: true, detail: `${h.inv.name} drained` };
  });
}

/**
 * Puts the nodes back in production, one every 160 ms: scontrol State=RESUME ends drain and down,
 * and Slurm refuses it for a node that is neither.
 * The node does not respond until its slurmd registers, a few seconds later. One whose slurmd never
 * does (it fails, or its host is off, without power or booting) goes down again once SlurmdTimeout has
 * passed, unless it answers by then.
 */
export function resume(w: World, hosts: string[], user: string) {
  const list = checked(w, hosts, user);
  return launch(w, 'resume', list, user, undefined, (h) => {
    const { name } = h.inv;
    if (!resumable(h)) return { ok: false, detail: notDown(name) };
    Object.assign(h.slurm!, { drain: false, down: false, reason: '', reasonAt: null });
    waitForSlurmd(w, h);
    return { ok: true, detail: `${name} resumed` };
  });
}
