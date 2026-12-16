// The host page's side of the way back to production: the facts of how the host was taken out,
// and the runs of its steps. The production state and the steps themselves are computed in
// `src/data/production.ts`.
import { PACK_NAMES, actionName } from '../../data/actionNames';
import type { ActionJob } from '../../data/model';
import {
  SLURM_UP,
  inMaintenance,
  isStale,
  noFreshData,
  slurmReasonParts,
  type HostInput,
  type ProductionStep,
  type StepId,
} from '../../data/production';

// The rules live in `src/data/production.ts`; the host page's importers keep reading them here.
export {
  dataAt,
  inMaintenance,
  isStale,
  latchedAt,
  leftProductionAt,
  noFreshData,
  productionOf,
  productionRecord,
  productionSteps,
  slurmOut,
  slurmReasonParts,
  toHandle,
  type HostDetailInput as PackInput,
  type HostInput,
  type Pack,
  type Production,
  type ProductionRecord,
  type ProductionStep,
  type StepId,
} from '../../data/production';

export type ProductionFact =
  | { kind: 'drained'; by: string | null; reason: string; at: number | null }
  | { kind: 'down'; reason: string; at: number | null }
  | { kind: 'maintenance'; since: number; by: string; reason: string };

/**
 * How the host was taken out, and what would still help before the repair: a drain on a node that
 * takes jobs, a maintenance on one that is not in it. The suggestions go once step 1 is done.
 */
export function productionFacts(
  input: HostInput,
  steps: ProductionStep[]
): { facts: ProductionFact[]; suggestions: ('drain' | 'maintStart')[] } {
  const { host, supervision } = input.detail;
  const facts: ProductionFact[] = [];
  const suggestions: ('drain' | 'maintStart')[] = [];
  const slurmFresh = host.slurm !== null && !isStale(input, 'slurm');
  const supervisionFresh = !isStale(input, 'supervision');
  if (slurmFresh && host.slurm === 'drain') {
    const { by, reason } = slurmReasonParts(host.slurmReason);
    facts.push({ kind: 'drained', by, reason, at: host.slurmReasonAt });
  } else if (slurmFresh && host.slurm === 'down') {
    facts.push({ kind: 'down', reason: host.slurmReason, at: host.slurmReasonAt });
  }
  if (supervisionFresh && inMaintenance(host) && supervision.maintenance !== null) {
    facts.push({ kind: 'maintenance', ...supervision.maintenance });
  }
  if (steps[0]?.state !== 'done') {
    if (slurmFresh && host.slurm !== null && SLURM_UP.includes(host.slurm))
      suggestions.push('drain');
    if (supervisionFresh && !inMaintenance(host)) suggestions.push('maintStart');
  }
  return { facts, suggestions };
}

export function stepsDone(steps: ProductionStep[]): number {
  return steps.filter((s) => s.state === 'done').length;
}

/** Why no other run starts while one goes: one run at a time on a page. */
export function stillRunning(kind: 'back' | 'takeOut'): string {
  return kind === 'takeOut'
    ? 'Taking out of production is still running.'
    : 'Back to production is still running.';
}

/** Why "Run the remaining steps" is disabled, in the spec's order; null when it is not. */
export function runBlockedReason(steps: ProductionStep[], takingOut: boolean): string | null {
  if (steps[0]?.state !== 'done') return 'Write down what was done first (step 1).';
  const stale = steps.find((s) => s.state === 'unknown')?.stale;
  if (stale !== undefined) {
    return `${PACK_NAMES[stale.pack]} has no fresh data: the steps cannot be checked.`;
  }
  return takingOut ? stillRunning('takeOut') : null;
}

export type RunStepId = Exclude<StepId, 'record'> | 'drain' | 'maintStart';

/** One step of a run, as the reducer reads it. */
export interface RunStep {
  id: RunStepId;
  /** The step's place in the list: "step 2". */
  number: number;
  pack: 'supervision' | 'slurm';
  /** 'state': done when the pack shows the target; 'job': done when the job succeeded. */
  after: 'state' | 'job';
  /** The target already holds: the step is never sent. */
  done: boolean;
  /** Why the step cannot be sent: a blocked or unknown step's reason. */
  stop: string | null;
  /** Probe now: the checks the last pass found failing, by label. */
  failing?: string[];
}

const RUN_ACTIONS: Record<RunStepId, { pack: RunStep['pack']; action: string }> = {
  probe: { pack: 'supervision', action: 'probe' },
  ack: { pack: 'supervision', action: 'acknowledge' },
  endMaint: { pack: 'supervision', action: 'maintenance stop' },
  resume: { pack: 'slurm', action: 'resume' },
  drain: { pack: 'slurm', action: 'drain' },
  maintStart: { pack: 'supervision', action: 'maintenance start' },
};

/** Steps 2 to 5 of the way back, each done when the pack shows its target. */
export function runStepsOf(steps: ProductionStep[], when: (t: number) => string): RunStep[] {
  const out: RunStep[] = [];
  steps.forEach((s, i) => {
    if (s.id === 'record') return;
    const { pack } = RUN_ACTIONS[s.id];
    const stop =
      s.state === 'blocked'
        ? (s.blockedBy ?? null)
        : s.state === 'unknown' && s.stale !== undefined
          ? noFreshData(s.stale.pack, s.stale.since, when)
          : null;
    out.push({
      id: s.id,
      number: i + 1,
      pack,
      after: 'state',
      done: s.state === 'done',
      stop,
      ...(s.failing !== undefined && s.failing.length > 0
        ? { failing: s.failing.map((p) => `${p.label} (${p.id})`) }
        : {}),
    });
  });
  return out;
}

/** Taking out of production: Drain, then Start maintenance, each done when its job succeeds. */
export const TAKE_OUT_STEPS: readonly RunStep[] = [
  { id: 'drain', number: 1, pack: 'slurm', after: 'job', done: false, stop: null },
  { id: 'maintStart', number: 2, pack: 'supervision', after: 'job', done: false, stop: null },
];

export interface Run {
  kind: 'back' | 'takeOut';
  ids: RunStepId[];
  /** The step in `ids` the run is at. */
  index: number;
  /** The job sent for that step, and when. */
  job: { id: string; sentAt: number } | null;
  /** Stop was pressed: end once the job in flight has ended. */
  stopping: boolean;
}

export type RunMove =
  | { move: 'send'; step: RunStepId }
  | { move: 'wait' }
  | { move: 'advance' }
  | { move: 'stop'; message: string }
  | { move: 'done' };

/** A job running longer than this stops the run; the job goes on. */
export const RUN_JOB_LIMIT_MS = 120_000;

/** A run step under its one name: "Probe now", "End maintenance". */
export const stepName = (id: RunStepId) => {
  const { pack, action } = RUN_ACTIONS[id];
  return actionName(pack, action);
};

/** "Probe now, End maintenance and Resume". */
export function joinNames(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * A run's stop, where it was: "Stopped at step 2: …" back to production, "Stopped at Drain: …"
 * taking out, whose two steps have no number on the page.
 */
export function stoppedAt(
  kind: Run['kind'],
  step: Pick<RunStep, 'id' | 'number'>,
  reason: string
): string {
  return `Stopped at ${kind === 'back' ? `step ${step.number}` : stepName(step.id)}: ${reason}`;
}

const failingMessage = (names: string[]) =>
  `${joinNames(names)} still ${names.length === 1 ? 'fails' : 'fail'}.`;

/**
 * What a run does next, from the steps as they are now and the jobs listed. It reads no clock:
 * `now` is the snapshot's. `refresh` is each pack's refresh period in seconds, as its source tile
 * gives it. A step the list no longer has counts as nothing to do.
 */
export function nextRunMove(
  run: Run,
  steps: readonly RunStep[],
  jobs: ActionJob[],
  now: number,
  refresh: { supervision: number; slurm: number }
): RunMove {
  const id = run.ids[run.index];
  if (id === undefined) return { move: 'done' };
  const step = steps.find((s) => s.id === id);
  if (step === undefined) return { move: 'advance' };

  const stop = (reason: string): RunMove => ({
    move: 'stop',
    message: stoppedAt(run.kind, step, reason),
  });
  const name = stepName(id);

  const sent = run.job;
  const job = sent === null ? null : jobs.find((j) => j.id === sent.id);
  // A job sent and no longer listed (the Director's Reset cluster, the job cap): the run can no
  // longer tell the state from its own work, so even a step that reads done stops it.
  if (job === undefined) return stop(`Lost track of ${name}: its job is no longer listed.`);
  if (step.done) return { move: 'advance' };

  const byYou = (after: RunStepId): RunMove => ({
    move: 'stop',
    message: `Stopped by you after ${stepName(after)}.`,
  });

  if (sent === null || job === null) {
    if (run.stopping) {
      const previous = run.ids[run.index - 1];
      return previous === undefined
        ? { move: 'stop', message: 'Stopped by you.' }
        : byYou(previous);
    }
    return step.stop !== null ? stop(step.stop) : { move: 'send', step: id };
  }

  if (job.state === 'failed') {
    if (step.failing !== undefined) return stop(failingMessage(step.failing));
    const result = job.hosts[0] === undefined ? undefined : job.results[job.hosts[0]];
    return stop(result?.detail || `${name} failed.`);
  }
  if (job.state === 'running') {
    return now - sent.sentAt >= RUN_JOB_LIMIT_MS
      ? stop(`${name} is still running after 2 minutes: the run stops, the job goes on.`)
      : { move: 'wait' };
  }
  if (run.stopping) return byYou(id);
  if (step.after === 'job') return { move: 'advance' };
  const endedAt = job.ended ?? job.started;
  if (now - endedAt <= 3 * refresh[step.pack] * 1000) return { move: 'wait' };
  return stop(`The job succeeded, but ${PACK_NAMES[step.pack]} does not show it yet.`);
}
