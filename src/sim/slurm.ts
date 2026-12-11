// Slurm: the scheduler that keeps the cluster busy, and the drain and resume actions of the Slurm
// pack API (bluebanquise-slurm-api, bluebanquise-slurm-node of the pack).
import type { SlurmState } from '../data/model';
import { fold } from '../data/nodeset';
import { drainReasonMax, validateReason } from '../data/validate';
import { audit, startJob } from './jobs';
import { int, pick } from './rng';
import {
  host,
  type PendingJob,
  type SimHost,
  type SimJob,
  type SlurmNode,
  type World,
} from './world';

const USERS = [
  'adupont',
  'bmartin',
  'cnguyen',
  'dlaurent',
  'emoreau',
  'fpetit',
  'glambert',
  'hroux',
  'ivincent',
  'jgarnier',
];
const ACCOUNTS = ['climate', 'cfd', 'genomics', 'ai-lab', 'materials', 'astro'];
const JOB_NAMES = {
  cpu: [
    'wrf_run',
    'gromacs_md',
    'openfoam_les',
    'cp2k_opt',
    'nemo_ocean',
    'vasp_relax',
    'lammps_eq',
    'namd_sim',
    'quantum_esp',
  ],
  gpu: [
    'train_llm',
    'pytorch_ddp',
    'alphafold',
    'gromacs_gpu',
    'jax_sweep',
    'vllm_bench',
    'diffusion_ft',
  ],
};
const WAIT_REASONS = ['Priority', 'Priority', 'Resources', 'QOSMaxCpuPerUserLimit'];

// A running job ends with this probability each tick, and the scheduler starts no job that takes
// the allocation over its cap.
const END = 0.004;
// Users keep the queue fed: each tick one job is submitted to a partition that has fewer than its
// BACKLOG jobs waiting, and one tick in ten (ARRIVAL_FULL) when both are full. With a fixed arrival
// rate the cluster would settle where starts match ends (about 100 jobs, well under the cap); a
// backlog gives the scheduler work at all times, so the allocation rises to the cap and stays
// there while jobs end. The backlog is per partition (30 jobs in all), or the few GPU nodes would
// fill the queue with jobs that cannot start and starve the CPU nodes.
const BACKLOG = { cpu: 24, gpu: 6 };
const ARRIVAL_FULL = 0.1;
const CAP = 0.82;
// The cluster starts this busy.
const FILL = 0.8;
// The scheduler looks at the first jobs of the queue and starts the first that fits (backfill: a
// job waiting for idle nodes does not hold back the smaller ones behind it), one per tick.
const QUEUE_DEPTH = 12;
const INITIAL_PENDING = 46;
// The pack worker runs its wrapper node by node: the time one node takes.
const STEP_MS = 160;

/** The state Slurm reports for a node; a node out of production hides what it runs. */
export function slurmState(node: SlurmNode): SlurmState {
  if (node.down) return 'down';
  if (node.drain) return 'drain';
  if (node.alloc === 0) return 'idle';
  return node.alloc >= node.cpus ? 'alloc' : 'mix';
}

// ─── Jobs ────────────────────────────────────────────────────────────────────────

const slurmNodes = (w: World) => w.hosts.filter((h) => h.slurm !== null);

const allocated = (w: World) => slurmNodes(w).reduce((n, h) => n + h.slurm!.alloc, 0);
const totalCpus = (w: World) => slurmNodes(w).reduce((n, h) => n + h.slurm!.cpus, 0);
/** The CPUs allocated over the CPUs of every node, drained or not. */
const utilisation = (w: World) => allocated(w) / totalCpus(w);

// A node takes a new job when it is in production: not drained, not down, powered on, and not in
// maintenance.
const takesJobs = (h: SimHost, partition: string) =>
  h.slurm !== null &&
  h.group.partition === partition &&
  !h.slurm.drain &&
  !h.slurm.down &&
  h.power.state === 'on' &&
  h.sup.maintenance === null;

/**
 * Starts a job from its request at `start`, or gives null when it does not fit now. A job on one
 * node that may share takes a node already busy first; any other takes idle nodes, side by side.
 */
export function spawnJob(w: World, p: PendingJob, start: number): SimJob | null {
  const pool = w.hosts.filter((h) => takesJobs(h, p.partition));
  let nodes: SimHost[];
  let per = p.perNode;
  if (p.shared) {
    const fits = pool.filter((h) => h.slurm!.cpus - h.slurm!.alloc >= per);
    const busy = fits.filter((h) => h.slurm!.alloc > 0);
    const candidates = busy.length > 0 ? busy : fits;
    if (candidates.length === 0) return null;
    nodes = [pick(w.rand, candidates)];
  } else {
    const idle = pool.filter((h) => h.slurm!.alloc === 0);
    if (idle.length < p.nodeCount) return null;
    const first = int(w.rand, 0, idle.length - p.nodeCount);
    nodes = idle.slice(first, first + p.nodeCount);
    per = nodes[0].slurm!.cpus;
  }
  const job: SimJob = {
    id: p.id,
    name: p.name,
    user: p.user,
    account: p.account,
    partition: p.partition,
    nodes: nodes.map((h) => h.inv.name),
    cpus: per * nodes.length,
    per,
    start,
    submit: p.submit,
    pinned: p.pinned,
  };
  for (const h of nodes) {
    h.slurm!.alloc += per;
    h.slurm!.jobs.push(job.id);
  }
  w.running.set(job.id, job);
  return job;
}

/** Ends a job: its nodes are free again. */
export function endJob(w: World, job: SimJob): void {
  for (const name of job.nodes) {
    const node = host(w, name).slurm!;
    node.alloc -= job.per;
    node.jobs = node.jobs.filter((id) => id !== job.id);
  }
  w.running.delete(job.id);
}

/** Takes a running job off its nodes and puts it at the head of the queue, reason `Requeued`. */
export function requeue(w: World, job: SimJob): void {
  const cpus = host(w, job.nodes[0]).slurm!.cpus;
  endJob(w, job);
  w.pending.unshift({
    id: job.id,
    name: job.name,
    user: job.user,
    account: job.account,
    partition: job.partition,
    nodeCount: job.nodes.length,
    perNode: job.per,
    shared: job.per < cpus,
    submit: job.submit,
    reason: 'Requeued',
    pinned: job.pinned,
  });
}

// The partition of a job, drawn: 70% of the jobs are for the CPU nodes.
const kind = (w: World) => (w.rand() < 0.7 ? 'cpu' : 'gpu');

// A job that somebody submitted at `submit`: its size and kind are drawn now.
function request(w: World, submit: number, partition: PendingJob['partition']): PendingJob {
  const nodeCount =
    partition === 'cpu'
      ? pick(w.rand, [1, 1, 1, 1, 2, 2, 2, 4, 4, 8, 16])
      : pick(w.rand, [1, 1, 1, 2, 2, 4]);
  const shared = nodeCount === 1 && w.rand() < 0.7;
  const whole = w.hosts.find((h) => h.group.partition === partition)!.group.cpus;
  return {
    id: w.nextJob++,
    name: pick(w.rand, JOB_NAMES[partition]),
    user: pick(w.rand, USERS),
    account: pick(w.rand, ACCOUNTS),
    partition,
    nodeCount,
    perNode: shared ? pick(w.rand, partition === 'cpu' ? [16, 32, 48, 64] : [24, 48]) : whole,
    shared,
    submit,
    reason: pick(w.rand, WAIT_REASONS),
    pinned: false,
  };
}

// True when the job would keep the allocation within the cap.
const fitsCap = (w: World, p: PendingJob) =>
  allocated(w) + p.nodeCount * p.perNode <= CAP * totalCpus(w);

/**
 * The jobs of the demo at its start: running ones up to about 80% allocated, started a while ago,
 * and a queue of jobs waiting.
 */
export function fillCluster(w: World, now: number): void {
  for (let tries = 0; utilisation(w) < FILL && tries < 900; tries++) {
    const start = now - int(w.rand, 60, 30000) * 1000;
    const p = request(w, start - int(w.rand, 5, 900) * 1000, kind(w));
    if (fitsCap(w, p)) spawnJob(w, p, start);
  }
  for (let i = 0; i < INITIAL_PENDING; i++) {
    w.pending.push(request(w, now - int(w.rand, 30, 7200) * 1000, kind(w)));
  }
}

/**
 * A step of the tick: running jobs end, a job may arrive, and the first job of the queue that fits
 * starts, within the allocation cap. A pinned job never ends.
 */
export function schedule(w: World, now: number): void {
  for (const job of [...w.running.values()]) {
    if (!job.pinned && w.rand() < END) endJob(w, job);
  }
  const room = (['cpu', 'gpu'] as const).filter(
    (part) => w.pending.filter((p) => p.partition === part).length < BACKLOG[part]
  );
  if (room.length > 0) {
    const partition = room.length === 2 ? kind(w) : room[0];
    w.pending.push(request(w, now, partition));
  } else if (w.rand() < ARRIVAL_FULL) {
    w.pending.push(request(w, now, kind(w)));
  }
  for (let i = 0; i < Math.min(QUEUE_DEPTH, w.pending.length); i++) {
    const p = w.pending[i];
    if (fitsCap(w, p) && spawnJob(w, p, now) !== null) {
      w.pending.splice(i, 1);
      return;
    }
  }
}

// ─── Drain and resume ────────────────────────────────────────────────────────────

/**
 * Drains a node for the Supervision on_fail command: the node goes out of production with
 * `reason` as it is, and the jobs it runs are requeued.
 */
export function drainAndRequeue(w: World, h: SimHost, reason: string): void {
  const node = h.slurm!;
  node.drain = true;
  node.reason = reason;
  for (const id of [...node.jobs]) requeue(w, w.running.get(id)!);
}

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
