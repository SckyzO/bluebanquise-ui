// Slurm: the scheduler that keeps the cluster busy, and what takes a node out of production. The drain
// and resume actions are in slurm-actions.ts.
import type { SlurmState } from '../data/model';
import { hostRuns } from './power';
import { int, pick } from './rng';
import {
  after,
  host,
  type PendingJob,
  type SimHost,
  type SimJob,
  type SlurmNode,
  type World,
} from './world';

export const USERS = [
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

/**
 * The GPUs allocated on a node follow its CPUs allocated: CPUs over the CPUs of one GPU, rounded
 * up, never more than the node has. A job does not ask for GPUs, so none is drawn: 1 GPU for 24
 * CPUs and 2 for 48 on a GPU node of 96 CPUs and 4 GPUs, all 4 for a whole node. A CPU node has
 * none. Derived from the node's total, so starting and ending jobs always agree.
 */
const syncGpus = (node: SlurmNode): void => {
  node.gpuAlloc =
    node.gpus === 0 ? 0 : Math.min(node.gpus, Math.ceil(node.alloc / (node.cpus / node.gpus)));
};

// A node takes a new job when it is in production: not drained, not down, not in maintenance, and
// its slurmd answers (sinfo: a node marked `*` is not allocated any new work). The slurmd answers
// only when its host runs (powered and booted); the BMC plays no part, so a host whose BMC does not
// answer, as c330's, still takes jobs.
const takesJobs = (w: World, h: SimHost, partition: string) =>
  h.slurm !== null &&
  h.group.partition === partition &&
  !h.slurm.drain &&
  !h.slurm.down &&
  h.sup.maintenance === null &&
  slurmdAnswers(w, h);

/**
 * Starts a job from its request at `start`, or gives null when it does not fit now. A job on one
 * node that may share takes a node already busy first; any other takes idle nodes, side by side.
 */
export function spawnJob(w: World, p: PendingJob, start: number): SimJob | null {
  const pool = w.hosts.filter((h) => takesJobs(w, h, p.partition));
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
    syncGpus(h.slurm!);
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
    syncGpus(node);
    node.jobs = node.jobs.filter((id) => id !== job.id);
  }
  w.running.delete(job.id);
}

/** Takes a running job off its nodes and puts it at the head of the queue, reason `Requeued`. */
function requeue(w: World, job: SimJob): void {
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

// ─── Out of production ───────────────────────────────────────────────────────────

/** Ends the jobs a node runs: its host lost its power, or restarted. */
export function killJobs(w: World, h: SimHost): void {
  for (const id of [...h.slurm!.jobs]) endJob(w, w.running.get(id)!);
}

/**
 * A node Slurm no longer hears from (its host is powered off, or its slurmd did not answer in
 * time): its jobs end, and Slurm marks it down, not responding, unless it is drained (a drained
 * node keeps the reason it was given).
 */
export function loseNode(w: World, h: SimHost): void {
  killJobs(w, h);
  if (!h.slurm!.drain) {
    Object.assign(h.slurm!, { down: true, reason: 'Not responding', reasonAt: w.now });
  }
}

// The services probe of the host says slurmd is not active: its output lists `<unit> <state>`,
// as c145's baseline fault does ("slurmd inactive (failed), sshd active"). The scheduler asks it of
// every node at every tick: a host with no services fault answers at once.
function slurmdFails(h: SimHost): boolean {
  const services = h.faults.ssh_check_services;
  return (
    services !== undefined &&
    services.split(', ').some((s) => s.startsWith('slurmd ') && s !== 'slurmd active')
  );
}

// Slurm hears from the node's slurmd: its host runs (powered, not booting: its slurmd registers
// once the boot ends), and its slurmd does not fail.
function slurmdAnswers(w: World, h: SimHost): boolean {
  return hostRuns(w, h) && !slurmdFails(h);
}

// slurm.conf SlurmdTimeout: how long slurmctld waits for the slurmd of a node to answer before it
// sets the node DOWN. 300 s is Slurm's default.
const SLURMD_TIMEOUT_MS = 300_000;

/**
 * Slurm hears nothing from the node, as sinfo marks it with `*`: it is down, or in production
 * while its slurmd does not answer (a node resumed that never registered: its slurmd fails, or its
 * host is off or without power; or a node whose host boots). The simulator writes a drained node
 * without `*`, as it does a drained node powered off.
 */
export function notResponding(w: World, h: SimHost): boolean {
  const node = h.slurm!;
  return node.down || (!node.drain && !slurmdAnswers(w, h));
}

/**
 * A resume asks the node's slurmd to register (scontrol: RESUME gives IDLE and NoResp until it
 * does). A slurmd that fails, or a host that is off or without power, never answers: once
 * SlurmdTimeout has passed, Slurm sets the node down, not responding, unless it is already down or
 * drained by then, or its slurmd answers (its host was powered on and booted, or its slurmd came
 * back). Each resume waits on its own: the first wait to end with the node in production and still
 * silent sets it down.
 */
export function waitForSlurmd(w: World, h: SimHost): void {
  if (slurmdAnswers(w, h)) return;
  after(w, SLURMD_TIMEOUT_MS, () => {
    if (!h.slurm!.down && !h.slurm!.drain && !slurmdAnswers(w, h)) loseNode(w, h);
  });
}

/**
 * The host of a node Slurm marked not responding has booted: its slurmd answers again, and the node
 * is back in production. A node whose slurmd fails stays down: Slurm still hears nothing from it.
 */
export function restoreNode(w: World, h: SimHost): void {
  const node = h.slurm!;
  if (node.down && node.reason === 'Not responding' && slurmdAnswers(w, h))
    Object.assign(node, { down: false, reason: '', reasonAt: null });
}

/**
 * Drains a node for the Supervision on_fail command: the node goes out of production with
 * `reason` as it is, and the jobs it runs are requeued.
 */
export function drainAndRequeue(w: World, h: SimHost, reason: string): void {
  const node = h.slurm!;
  node.drain = true;
  node.reason = reason;
  node.reasonAt = w.now;
  for (const id of [...node.jobs]) requeue(w, w.running.get(id)!);
}
