// The host page's side of the way back to production: the runs of its steps. The production state
// and the steps themselves are computed in `src/data/production.ts`.
import { PACK_NAMES, actionName } from '../../data/actionNames';
import { checkShort, notCheckedText } from '../../data/checks';
import type { ActionJob } from '../../data/model';
import { joinNames } from '../../data/joinNames';
import { noFreshData, staleName, type ProductionStep, type StepId } from '../../data/production';

// The rules live in `src/data/production.ts`; the host page's importers keep reading them here.
export {
  dataAt,
  inMaintenance,
  isStale,
  latchedAt,
  maintenanceTail,
  leftProductionAt,
  noFreshData,
  productionOf,
  productionRecord,
  productionSteps,
  saysDraining,
  slurmOut,
  slurmReasonParts,
  toHandle,
  type HostDetailInput as PackInput,
  type HostInput,
  type LastData,
  type Production,
  type ProductionRecord,
  type ProductionStep,
  type StepId,
} from '../../data/production';

export function stepsDone(steps: ProductionStep[]): number {
  return steps.filter((s) => s.state === 'done').length;
}

/**
 * The next step: the first one to do or that failed. A step that is blocked, or unknown while its
 * source is stale, is not one anyone can act on, so it is never next.
 */
export function nextStep(steps: ProductionStep[]): ProductionStep | undefined {
  return steps.find((s) => s.state === 'todo' || s.state === 'failed');
}

/** Why no other run starts while one goes: one run at a time on a page. */
export function stillRunning(kind: 'back' | 'takeOut'): string {
  return kind === 'takeOut'
    ? 'Taking out of production is still running.'
    : 'Back to production is still running.';
}

/** Why "Run the remaining steps" is disabled, the first reason that holds; null when it is not. */
export function runBlockedReason(steps: ProductionStep[], takingOut: boolean): string | null {
  const record = steps.find((s) => s.id === 'record');
  // An unknown one may well be written: what is stale says so below.
  if (record !== undefined && record.state !== 'done' && record.state !== 'unknown') {
    return `Write down what was done first (step ${steps.indexOf(record) + 1}).`;
  }
  const stale = steps.find((s) => s.state === 'unknown')?.stale;
  if (stale !== undefined) {
    return `${staleName(stale.pack)} has no fresh data: the steps cannot be checked.`;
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
  /** What stops it ends by itself: a run that sent the step waits. */
  waits?: true;
  /** Probe now: the checks the last pass found failing, by label. */
  failing?: string[];
  /**
   * Probe now, not done: why the pass that ended at `at` does not do it, a probe not checked.
   * `eventsUnread` when only the host's events, which have not come yet, keep it to do.
   */
  notChecked?: { text: string; at: number; eventsUnread?: true };
}

const RUN_ACTIONS: Record<RunStepId, { pack: RunStep['pack']; action: string }> = {
  probe: { pack: 'supervision', action: 'probe' },
  ack: { pack: 'supervision', action: 'acknowledge' },
  endMaint: { pack: 'supervision', action: 'maintenance stop' },
  resume: { pack: 'slurm', action: 'resume' },
  drain: { pack: 'slurm', action: 'drain' },
  maintStart: { pack: 'supervision', action: 'maintenance start' },
};

/** The run steps of the way back, each done when the pack shows its target. */
export function runStepsOf(steps: ProductionStep[], when: (t: number) => string): RunStep[] {
  const out: RunStep[] = [];
  steps.forEach((s, i) => {
    if (s.id === 'record') return;
    const { pack } = RUN_ACTIONS[s.id];
    const stop =
      s.state === 'blocked'
        ? // The page greys it with no reason beside it: a run does not send it either.
          (s.blockedBy ?? 'An earlier step is not done.')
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
      ...(s.waits && { waits: true }),
      ...(s.failing !== undefined && s.failing.length > 0
        ? { failing: s.failing.map((p) => `${p.label} (${checkShort(p.id)})`) }
        : {}),
      ...(s.state === 'todo' &&
        s.notChecked !== undefined && {
          notChecked: {
            text: s.hint ?? `${notCheckedText(s.notChecked.probes.map((p) => p.id))}.`,
            at: s.notChecked.at,
            ...(s.notChecked.eventsUnread && { eventsUnread: true }),
          },
        }),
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
  if (step.waits) return { move: 'wait' };
  const endedAt = job.ended ?? job.started;
  const isEarly = now - endedAt <= 3 * refresh[step.pack] * 1000;
  // The pass of this job is there: only the host's events, not read yet, can still do the step.
  const { notChecked } = step;
  if (notChecked && notChecked.at >= job.started && !(notChecked.eventsUnread && isEarly)) {
    return stop(notChecked.text);
  }
  if (isEarly) return { move: 'wait' };
  return stop(`The job succeeded, but ${PACK_NAMES[step.pack]} does not show it yet.`);
}
