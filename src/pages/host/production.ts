// A node's production state, from what its packs say, and the one rule for a pack that says
// nothing fresh of it; from that state, the steps back to production and the facts of how the
// host was taken out.
import { actionName } from '../../data/actionNames';
import type {
  ActionJob,
  Alert,
  ClusterEvent,
  Host,
  HostDetail,
  ProbeResult,
  Snapshot,
} from '../../data/model';

/** What the host page reads about one host: its own alerts and events only. */
export interface HostInput {
  detail: HostDetail;
  alerts: Alert[];
  events: ClusterEvent[];
  sources: Snapshot['sources'];
}

/** What the packs say of the host: its detail, and the time of each pack's data. */
export type PackInput = Pick<HostInput, 'detail' | 'sources'>;

export type Pack = 'supervision' | 'operation' | 'slurm';

export type Production =
  | { state: 'in' }
  | { state: 'out'; toHandle: number }
  | { state: 'unknown'; pack: 'supervision' | 'slurm' };

/**
 * A pack says nothing fresh of the host: it answers `unknown` for it (its data is older than three
 * refresh periods), or it never answered and has no summary, so no key on the host and a tile with
 * asOf 0. A Slurm that never answered is stale on every host: nothing tells its nodes apart.
 */
export function isStale({ detail, sources }: PackInput, pack: Pack): boolean {
  return detail.host.packs[pack] === 'unknown' || sources[pack].asOf === 0;
}

/**
 * The time of what a pack says of the host, fresh or not: Supervision's last pass on it, as
 * Supervision has no read time of its own, else the time of the pack's data; null when it never
 * answered.
 */
export function dataAt({ detail, sources }: PackInput, pack: Pack): number | null {
  return pack === 'supervision' ? detail.supervision.lastProbe : sources[pack].asOf || null;
}

const PACK_NAMES: Record<Pack, string> = {
  supervision: 'Supervision',
  operation: 'Operation',
  slurm: 'Slurm',
};

/**
 * What a stale pack leaves of the host, in the words the pill's tooltip and the State card share:
 * "Never probed", "No data yet from Slurm", "No fresh data from Slurm since 10:02 UTC", "No fresh
 * data from Supervision, last pass at 09:40 UTC". The band's titles put the pack first (`title`):
 * "Supervision: never probed", "Slurm: no data yet", "Slurm: no fresh data since 10:02 UTC".
 */
export function noFreshData(
  pack: Pack,
  since: number | null,
  when: (t: number) => string,
  form: 'sentence' | 'title' = 'sentence'
): string {
  const name = PACK_NAMES[pack];
  const title = form === 'title';
  if (since === null) {
    if (pack === 'supervision') return title ? `${name}: never probed` : 'Never probed';
    return title ? `${name}: no data yet` : `No data yet from ${name}`;
  }
  const at = pack === 'supervision' ? `, last pass at ${when(since)}` : ` since ${when(since)}`;
  return title ? `${name}: no fresh data${at}` : `No fresh data from ${name}${at}`;
}

/** Slurm stores a drain reason as `[<user>] <reason>`; one with no brackets has no author. */
export function slurmReasonParts(reason: string): { by: string | null; reason: string } {
  const match = /^\[([^\]]+)\]\s*(.*)$/s.exec(reason);
  return match === null ? { by: null, reason } : { by: match[1]!, reason: match[2]! };
}

/** When the host's latched error was written: its newest Supervision error, null when none is left. */
export function latchedAt(events: ClusterEvent[]): number | null {
  const errors = events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
  return errors.length === 0 ? null : Math.max(...errors.map((e) => e.ts));
}

/** Slurm holds the node out: draining, or down. */
export function slurmOut(host: Host): boolean {
  return host.slurm === 'drain' || host.slurm === 'down';
}

/** Supervision says maintenance: the one test of it, for the pill's count and the band's row. */
export function inMaintenance(host: Host): boolean {
  return host.packs.supervision === 'maintenance';
}

/**
 * The states that have an item in the Actions menu: a latched error, a Slurm drain or down, a
 * maintenance. A pack with no fresh data counts nothing: its state is unknown.
 */
export function toHandle(input: PackInput): number {
  const { host } = input.detail;
  let n = 0;
  if (!isStale(input, 'supervision')) {
    if (host.latched) n++;
    if (inMaintenance(host)) n++;
  }
  if (!isStale(input, 'slurm') && slurmOut(host)) n++;
  return n;
}

/** Operation is not part of it: a host powered off fails its SSH check, so Supervision says it. */
export function productionOf(input: PackInput): Production {
  const { packs } = input.detail.host;
  const out = (pack: 'supervision' | 'slurm') =>
    !isStale(input, pack) && (packs[pack] === 'maintenance' || packs[pack] === 'error');
  if (out('supervision') || out('slurm')) return { state: 'out', toHandle: toHandle(input) };
  // Supervision vouches for every host: stale, or silent on this one, the state is unknown.
  if (isStale(input, 'supervision') || packs.supervision !== 'ok') {
    return { state: 'unknown', pack: 'supervision' };
  }
  // A host that fresh Slurm data does not list is not a Slurm node.
  if (isStale(input, 'slurm')) return { state: 'unknown', pack: 'slurm' };
  return { state: 'in' };
}

export type StepId = 'record' | 'probe' | 'ack' | 'endMaint' | 'resume';

/** What step 1 reads: a note on the host, or a logbook entry. */
export interface ProductionRecord {
  kind: 'note' | 'logbook';
  text: string;
  by: string;
  at: number;
}

export interface ProductionStep {
  id: StepId;
  state: 'done' | 'todo' | 'blocked' | 'unknown' | 'failed';
  /** Why a blocked step cannot be done yet. */
  blockedBy?: string;
  /** The pack that has no fresh data for an unknown step, and the time of its last data. */
  stale?: { pack: 'supervision' | 'slurm'; since: number | null };
  /** Step 1 once done: the record that did it. */
  record?: ProductionRecord;
  /** Step 2 failed: the checks the last pass found failing. */
  failing?: ProbeResult[];
  /** Step 1 only, when it is not done and no start time is known. */
  hint?: string;
}

const NO_START_TIME = 'No start time is known: any note or logbook entry counts.';
const SLURM_UP = ['idle', 'mix', 'alloc'];

/**
 * When the host left production: the earliest of the maintenance's `since`, `slurmReasonAt` of a
 * drain or a down, and the newest Supervision `Error` event while the host is out of production,
 * acknowledged or not: acknowledging must not move the start. A new error later moves it forward.
 * A pack with no fresh data says nothing. null when none is known.
 */
export function leftProductionAt(input: HostInput): number | null {
  const { host, supervision } = input.detail;
  const marks: number[] = [];
  if (!isStale(input, 'supervision')) {
    if (inMaintenance(host) && supervision.maintenance !== null) {
      marks.push(supervision.maintenance.since);
    }
    const errorAt = productionOf(input).state === 'out' ? latchedAt(input.events) : null;
    if (errorAt !== null) marks.push(errorAt);
  }
  const drained = slurmOut(host);
  if (drained && !isStale(input, 'slurm') && host.slurmReasonAt !== null) {
    marks.push(host.slurmReasonAt);
  }
  return marks.length === 0 ? null : Math.min(...marks);
}

/**
 * The newest record, note or logbook entry, at or after `leftProductionAt`; any record when it is
 * null. A note and an entry written in the same ms: the note.
 */
export function productionRecord(input: HostInput): ProductionRecord | null {
  const left = leftProductionAt(input);
  const { notes, logbook } = input.detail.store;
  const records: ProductionRecord[] = [
    ...notes.map(({ text, by, at }) => ({ kind: 'note' as const, text, by, at })),
    ...logbook.map(({ text, by, at }) => ({ kind: 'logbook' as const, text, by, at })),
  ];
  let newest: ProductionRecord | null = null;
  for (const record of records) {
    if (left !== null && record.at < left) continue;
    if (newest === null || record.at > newest.at) newest = record;
  }
  return newest;
}

/** A node Slurm lists, or whose Slurm says nothing fresh: then it may well be one. */
function hasSlurmStep(input: HostInput): boolean {
  return input.detail.host.slurm !== null || isStale(input, 'slurm');
}

/** Steps 1 to 5 of the way back, each computed from the state: done when its target holds. */
export function productionSteps(input: HostInput): ProductionStep[] {
  const { host, supervision } = input.detail;
  const record = productionRecord(input);
  const steps: ProductionStep[] = [];

  steps.push(
    record !== null
      ? { id: 'record', state: 'done', record }
      : {
          id: 'record',
          state: 'todo',
          ...(leftProductionAt(input) === null ? { hint: NO_START_TIME } : {}),
        }
  );

  // A step on a pack with no fresh data is unknown: not done, not blocked.
  const unknown = (id: StepId, pack: 'supervision' | 'slurm'): ProductionStep | null =>
    isStale(input, pack)
      ? { id, state: 'unknown', stale: { pack, since: dataAt(input, pack) } }
      : null;
  const doneBefore = (n: number) => steps.slice(1, n).every((s) => s.state === 'done');

  const passing = supervision.probes.length > 0 && supervision.probes.every((p) => p.ok === true);
  // A pass from before the record proves nothing.
  const afterRecord =
    supervision.lastProbe !== null && (record === null || supervision.lastProbe > record.at);
  const failing = supervision.probes.filter((p) => p.ok === false);
  steps.push(
    unknown('probe', 'supervision') ??
      (passing && afterRecord
        ? { id: 'probe', state: 'done' }
        : afterRecord && failing.length > 0
          ? { id: 'probe', state: 'failed', failing }
          : { id: 'probe', state: 'todo' })
  );

  steps.push(
    unknown('ack', 'supervision') ??
      (!host.latched
        ? { id: 'ack', state: 'done' }
        : doneBefore(2)
          ? { id: 'ack', state: 'todo' }
          : {
              id: 'ack',
              state: 'blocked',
              blockedBy: 'Probes still fail: acknowledge once they pass.',
            })
  );

  steps.push(
    unknown('endMaint', 'supervision') ??
      (!inMaintenance(host)
        ? { id: 'endMaint', state: 'done' }
        : doneBefore(3)
          ? { id: 'endMaint', state: 'todo' }
          : {
              id: 'endMaint',
              state: 'blocked',
              blockedBy:
                'Once the probes pass and the error is acknowledged: the loop takes the host back at once.',
            })
  );

  if (hasSlurmStep(input)) {
    steps.push(
      unknown('resume', 'slurm') ??
        (host.slurm !== null && SLURM_UP.includes(host.slurm)
          ? { id: 'resume', state: 'done' }
          : doneBefore(4)
            ? { id: 'resume', state: 'todo' }
            : { id: 'resume', state: 'blocked', blockedBy: 'Once Supervision is clear.' })
    );
  }
  return steps;
}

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
