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

// The load of the site (`w.site.load`) says how often a running job ends, and how many jobs wait.
// Users keep the queue fed: each tick one job is submitted to a partition that has fewer jobs
// waiting than its backlog, and now and then one more (`arrival`) when both are full. With a fixed
// arrival rate the cluster would settle where starts match ends (about 100 jobs on the medium one,
// well under the cap); a backlog gives the scheduler work at all times, so the allocation rises to
// the cap and stays there while jobs end. The backlog is per partition, or the few GPU nodes would
// fill the queue with jobs that cannot start and starve the CPU nodes.

// The scheduler starts no job that takes the allocation over this.
const CAP = 0.82;
// The cluster starts this busy.
const FILL = 0.8;
// The scheduler looks at the first jobs of each partition's queue and starts the first that fits
// (backfill: a job waiting for idle nodes does not hold back the smaller ones behind it), one per
// tick. The depth is per partition, or the waiting jobs of a partition whose nodes are off would
// fill it and no job of the other would start.
const QUEUE_DEPTH = 12;

/** The state Slurm reports for a node; a node out of production hides what it runs, a drain a down. */
export function slurmState(node: SlurmNode): Exclude<SlurmState, 'resuming'> {
  if (node.drain) return 'drain';
  if (node.down) return 'down';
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
    shared: p.shared,
    start,
    submit: p.submit,
    pinned: false,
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

// The partition of a job, drawn: 70% of the jobs are for the CPU nodes.
const kind = (w: World) => (w.rand() < 0.7 ? 'cpu' : 'gpu');

// A job that somebody submitted at `submit`: its size and kind are drawn now.
function request(w: World, submit: number, partition: PendingJob['partition']): PendingJob {
  const { cpuNodes, gpuNodes } = w.site.load;
  const nodeCount = pick(w.rand, partition === 'cpu' ? cpuNodes : gpuNodes);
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
  };
}

/** The begin time a job still waits for (Slurm's reason BeginTime), or null: it may start now. */
export const beginTime = (w: World, p: PendingJob): number | null =>
  p.beginAt !== undefined && p.beginAt > w.now ? p.beginAt : null;

// Says whether a job would keep the allocation of this moment within the cap. The sums over the nodes
// are done once, for all the jobs it is asked about.
function withinCap(w: World): (p: PendingJob) => boolean {
  const busy = allocated(w);
  const most = CAP * totalCpus(w);
  return (p) => busy + p.nodeCount * p.perNode <= most;
}

/**
 * The jobs of the demo at its start: running ones up to about 80% allocated, started a while ago,
 * and a queue of jobs waiting.
 */
export function fillCluster(w: World, now: number): void {
  const { fillTries, pending } = w.site.load;
  for (let tries = 0; utilisation(w) < FILL && tries < fillTries; tries++) {
    const start = now - int(w.rand, 60, 30000) * 1000;
    const p = request(w, start - int(w.rand, 5, 900) * 1000, kind(w));
    if (withinCap(w)(p)) spawnJob(w, p, start);
  }
  for (let i = 0; i < pending; i++) {
    w.pending.push(request(w, now - int(w.rand, 30, 7200) * 1000, kind(w)));
  }
}

/**
 * A step of the tick: running jobs end, a job may arrive, and the first job of the queue that fits
 * starts, within the allocation cap. A pinned job never ends, and a job whose begin time is to come
 * is passed over.
 */
export function schedule(w: World, now: number): void {
  const { end, backlog, arrival } = w.site.load;
  for (const job of [...w.running.values()]) {
    if (!job.pinned && w.rand() < end) endJob(w, job);
  }
  const room = (['cpu', 'gpu'] as const).filter(
    (part) => w.pending.filter((p) => p.partition === part).length < backlog[part]
  );
  if (room.length > 0) {
    const partition = room.length === 2 ? kind(w) : room[0];
    w.pending.push(request(w, now, partition));
  } else if (w.rand() < arrival) {
    w.pending.push(request(w, now, kind(w)));
  }
  const fits = withinCap(w);
  const seen = { cpu: 0, gpu: 0 };
  for (const p of w.pending) {
    if (beginTime(w, p) !== null || seen[p.partition] === QUEUE_DEPTH) continue;
    seen[p.partition]++;
    if (fits(p) && spawnJob(w, p, now) !== null) {
      w.pending.splice(w.pending.indexOf(p), 1);
      return;
    }
  }
}

// ─── Out of production ───────────────────────────────────────────────────────────

// How long a job back in the queue waits before it may start again: slurmctld gives it a begin time
// one second past the life of a job credential, 120 s by default (batch_requeue_fini).
const REQUEUE_WAIT_MS = 121_000;

/**
 * The host of a node lost its power, or restarted: each job it runs ends, on its other nodes too,
 * and goes back in the queue. That is Slurm's default for a batch job (slurm.conf JobRequeue=1, a
 * job submitted without --no-requeue): it keeps its id, counts as submitted now, and may start again
 * once its begin time has come. Every job here is a batch one: Slurm would end an interactive one
 * (salloc, srun) for good.
 */
export function requeueJobs(w: World, h: SimHost): void {
  for (const id of [...h.slurm!.jobs]) {
    const job = w.running.get(id)!;
    endJob(w, job);
    w.pending.push({
      id: job.id,
      name: job.name,
      user: job.user,
      account: job.account,
      partition: job.partition,
      nodeCount: job.nodes.length,
      perNode: job.per,
      shared: job.shared,
      submit: w.now,
      reason: 'Priority',
      beginAt: w.now + REQUEUE_WAIT_MS,
    });
  }
}

// The reason Slurm gives a node it loses.
const SILENT = 'Not responding';

const lostReason = ({ drain, reason }: SlurmNode): string => {
  if (!drain || reason === '') return SILENT;
  return reason.includes(` : ${SILENT}`) ? reason : `${reason} : ${SILENT}`;
};

/**
 * A node Slurm no longer hears from (its host is powered off, or its slurmd did not answer in
 * time): its jobs go back in the queue, and Slurm marks it down, not responding. A drained node is
 * marked too: it stays drained, "Not responding" goes after its reason, once however many times it is
 * lost, and the time of the reason is the one of the loss (set_node_reason, slurmctld/node_mgr.c,
 * 23.11 and later).
 */
export function loseNode(w: World, h: SimHost): void {
  requeueJobs(w, h);
  const node = h.slurm!;
  if (node.drain && node.down) return;
  Object.assign(node, { down: true, reason: lostReason(node), reasonAt: w.now });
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

// The slurmd of the node can answer Slurm: its host runs (powered, not booting: its slurmd registers
// once the boot ends), and it does not fail.
const slurmdRuns = (w: World, h: SimHost): boolean => hostRuns(w, h) && !slurmdFails(h);

// How long a slurmd that runs takes to register after a resume: slurmctld asks it at once, and Slurm
// says that the node does not respond until then.
const REGISTER_MS = 10_000;

// Slurm hears from the node's slurmd: it runs, and has registered since the last resume.
const slurmdAnswers = (w: World, h: SimHost): boolean =>
  slurmdRuns(w, h) && w.now >= (h.slurm!.registersAt ?? 0);

// slurm.conf SlurmdTimeout: how long slurmctld waits for the slurmd of a node to answer before it
// sets the node DOWN. 300 s is Slurm's default.
const SLURMD_TIMEOUT_MS = 300_000;

/**
 * Slurm hears nothing from the node, as sinfo marks it with `*`: it is down, or its slurmd does not
 * answer (a node resumed that has not registered yet, or never will: its slurmd fails, or its host is
 * off or without power; or a node whose host boots), drained or not.
 */
export function notResponding(w: World, h: SimHost): boolean {
  return h.slurm!.down || !slurmdAnswers(w, h);
}

/**
 * A resume asks the node's slurmd to register: the node does not respond until it does, and takes no
 * job (update_node, slurmctld/node_mgr.c: _require_node_reg). It takes a few seconds. A slurmd that
 * fails, or a host that is off or without power, never answers: once SlurmdTimeout has passed, Slurm
 * sets the node down, not responding, drained again or not, unless it is already down by then, or its
 * slurmd runs (its host was powered on and booted, or its slurmd came back). Each resume waits on
 * its own: the first wait to end with the node still silent sets it down.
 */
export function waitForSlurmd(w: World, h: SimHost): void {
  h.slurm!.registersAt = w.now + REGISTER_MS;
  if (slurmdRuns(w, h)) return;
  after(w, SLURMD_TIMEOUT_MS, () => {
    if (!h.slurm!.down && !slurmdRuns(w, h)) loseNode(w, h);
  });
}

/**
 * The host of a node Slurm marked not responding has booted: its slurmd answers again, and the node
 * is back in production. One that is drained stays so, with what Slurm wrote when it lost it. A node
 * whose slurmd fails stays down: Slurm still hears nothing from it.
 */
export function restoreNode(w: World, h: SimHost): void {
  const node = h.slurm!;
  if (!node.down || !slurmdRuns(w, h)) return;
  if (node.drain) node.down = false;
  else if (node.reason === SILENT) {
    Object.assign(node, { down: false, reason: '', reasonAt: null });
  }
}
