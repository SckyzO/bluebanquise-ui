// The return of a plan: the probe of the nodes it put in maintenance, the end of the maintenance of
// those that pass, the resume of those it drained, then its last state. A step is written before the
// packs are called, and the write that closes one opens the next. It is tried for as long as it takes.
import type { PlanRow } from '../db/repository';
import {
  backEntry,
  backOf,
  countBackFrom,
  failMute,
  finished,
  hasBegun,
  isHeard,
  isOver,
  lastEntry,
  markEnded,
  movedOn,
  nextUnder,
  notBack,
  readable,
  reopenOne,
  settleProbes,
  settleResumes,
  settleStops,
  undecided,
  witnessOf,
  type Back,
  type BackRun,
  type BackUnder,
  type Idle,
  type Out,
} from './back';
import type { Calls, Recheck, Written } from './calls';
import type { Lease } from './lease';
import type { NodeReader, Nodes } from './nodes';
import type { PackClient } from './packs';
import { createProbes } from './probes';
import type { Silent } from './silent';
import { CALLS_MS, isDue, type Steps } from './steps';
import { adoptJobs, explain, fail } from './under';

/** A step to open, or the nodes that are not back once there is none left. */
type Next = { name: Back; step: BackUnder; send: Send } | { name: null; out: Out };
/** Makes the first calls of a step, and gives the silence that it waits for, null for none. */
type Send = (run: BackRun) => Promise<Silent | null>;

type Deps = {
  lease: Lease;
  steps: Steps;
  calls: Calls;
  packs: PackClient;
  /** The time of day, ms. */
  now(): number;
  /** The server stops. */
  stop: AbortSignal;
};

/** The audit lines name a step as the ones of the drain and the start do. */
const AUDITED: Record<Back, string> = {
  probe: 'plan.probe',
  stop: 'plan.maintenance.stop',
  resume: 'plan.resume',
};

export function createReturn({ lease, steps, calls, packs, now, stop }: Deps) {
  /** The steps under way, by plan, and the lease each is known under. A new server has none. */
  const known = new Map<string, { term: number; run: BackRun }>();
  const probes = createProbes({ packs, calls, now, keep: steps.keep });

  /** Opens the return of a plan whose end is due. Gives its row, or null when it is not any more. */
  const begin = (plan: PlanRow): Promise<PlanRow | null> =>
    lease.asLeader(async (rows) => {
      const row = await steps.rowOf(rows, plan.id, null);
      if (row === null || row.returning || !isDue(row, 'end', now())) return null;
      const opened = { ...row, returning: true, returningAt: now() };
      await rows.savePlan(opened);
      await rows.moveRevision();
      return opened;
    });

  /** The packs answer at last, at `at`: the end begins there, and its last entry says how late. */
  const beginAt = (plan: PlanRow, at: number): Promise<void> =>
    lease.asLeader(async (rows) => {
      const row = await steps.rowOf(rows, plan.id, plan.step);
      if (row !== null) await rows.savePlan({ ...row, returningAt: at });
    });

  /** The step that is open in the row, as this server knows it, or picked up from another one. */
  function runOf(plan: PlanRow, until: number): BackRun | Idle {
    if (plan.step === null) return { plan, name: null, step: backOf(plan, now()), until };
    const { at } = plan.step;
    const name = plan.step.name as Back;
    const last = known.get(plan.id);
    const isKnown = last?.term === lease.term() && last.run.name === name && last.run.at === at;
    const step = isKnown ? last.run.step : backOf(plan, now());
    countBackFrom(step, now());
    const run = { plan, name, at, step, until };
    known.set(plan.id, { term: lease.term(), run });
    return run;
  }

  const read = (
    { plan, step }: BackRun | Idle,
    name: Back,
    hosts: readonly string[],
    reader: NodeReader,
    judged?: ReadonlySet<string>,
    until?: number
  ) => {
    const slurmUntil = Math.max(plan.slurmUntil ?? 0, step.slurmUntil ?? 0);
    return reader.read({ plan, step: name, hosts, judged, slurmUntil, until });
  };

  /** Until when to read: half of the time that is left, or none of it would be left for the calls. */
  const halfOf = ({ until }: BackRun | Idle) => now() + (until - now()) / 2;

  /** The hosts of a resume whose job could not be looked for. The jobs that were found are followed. */
  const findJobs = async (run: BackRun, nodes: Nodes): Promise<ReadonlySet<string>> =>
    run.name === 'resume' ? (await calls.findJobs(run, nodes)).unfound : new Set();

  /** Decides on these open hosts, but for those of `unfound`, and gives those to call for. */
  function settle(
    run: BackRun,
    nodes: Nodes,
    hosts: string[],
    unfound: ReadonlySet<string>
  ): string[] {
    const known = readable(run, nodes, hosts);
    if (run.name === 'probe') return settleProbes(run, nodes, known);
    if (run.name === 'stop') return settleStops(run, nodes, known, now());
    // The others have their job.
    const left = known.filter((host) => run.step.open.has(host) && !unfound.has(host));
    return settleResumes(run, nodes, calls.withoutOwn(run, left, nodes.jobs.listed));
  }

  /** Counts the calls of the step that had an answer, and fails the hosts to wait for no more. */
  const writtenOf =
    ({ plan, name, step }: BackRun): Written =>
    (answered, lost) =>
      failMute(step, steps.written(plan, name, answered, lost));

  /**
   * Calls for these hosts. The calls of a step take time, and a node may change meanwhile: those of a
   * probe change nothing, and before the others each group is read again. Gives why the hosts whose
   * call had no answer wait, null when there are none.
   */
  async function send(
    run: BackRun,
    targets: string[],
    nodes: Pick<Nodes, 'passOf' | 'slurmAsOf'>,
    reader: NodeReader
  ): Promise<Silent | null> {
    const { name, step } = run;
    const recheck: Recheck = async (hosts) => {
      const again = await read(run, name, hosts, reader, new Set(hosts));
      if ('silent' in again) {
        explain(step, hosts, again.silent);
        return null;
      }
      // Their older jobs were looked for before. Doing it again would take time, and somebody may take
      // a node meanwhile.
      if (name === 'resume') adoptJobs(run, again.jobs.listed);
      return settle(run, again, hosts, new Set());
    };
    const written = writtenOf(run);
    if (name === 'probe') await probes.send(run, targets, nodes, written);
    else if (name === 'stop') await calls.sendMaintenances(run, targets, written, recheck);
    else await calls.sendToSlurm(run, targets, nodes, recheck);
    const [lost] = step.lost.keys();
    if (lost === undefined) return null;
    return { pack: name === 'resume' ? 'slurm' : 'supervision', silent: step.open.get(lost)! };
  }

  /** Those that have had no answer for too long, by what was read and by `isMute`. */
  function overdue(
    { plan }: BackRun | Idle,
    hosts: string[],
    nodes: Nodes | Silent,
    isMute: (host: string) => boolean
  ): Set<string> {
    if ('silent' in nodes) {
      // Without Slurm, nothing was asked of Supervision.
      return nodes.pack === 'slurm' ? new Set() : steps.overdue(plan, hosts, true, isMute);
    }
    const { isDown, unanswered, unread } = nodes;
    const asked = hosts.filter((host) => isMute(host) || !unread.has(host));
    return steps.overdue(plan, asked, isDown, (host) => isMute(host) || unanswered.has(host));
  }

  /** Goes on with a step that is open. Gives the silence that it waits for, null for none. */
  async function goOn(run: BackRun, reader: NodeReader): Promise<Silent | null> {
    const { plan, name, step } = run;
    const gone = name === 'resume' ? await reader.slurmGone(plan) : null;
    if (gone !== null) {
      failGone(step, [...step.open.keys(), ...step.jobs.keys()], gone);
      step.jobs.clear();
      return null;
    }
    if (name === 'probe' && steps.isUntold(plan, name, [...step.open.keys()])) {
      const witness = step.took.size > 0 ? undefined : witnessOf(run);
      if (witness === undefined) reopenOne(step);
      else await probes.sendWitness(run, witness, writtenOf(run));
    }
    const { silence, mute, heard } =
      name === 'probe'
        ? await probes.follow(run)
        : { silence: await calls.follow(run), mute: new Set<string>(), heard: [] };
    steps.heard(plan, heard);
    // The nodes of the jobs with no answer too: they say whether the pack is there.
    const hosts = [...step.open.keys(), ...mute];
    if (hosts.length === 0 || stop.aborted) return silence;
    const judged = name === 'probe' ? new Set(step.proofs.keys()) : new Set(hosts);
    const nodes = await read(run, name, hosts, reader, judged, halfOf(run));
    const late = overdue(run, hosts, nodes, (host) => mute.has(host));
    if ('silent' in nodes) return nodes;
    const unfound = await findJobs(run, nodes);
    const targets = settle(run, nodes, [...step.open.keys()], unfound);
    failMute(
      step,
      [...late].filter((host) => step.open.has(host) || step.jobs.has(host))
    );
    await steps.keep(run, hosts);
    const unheard = await send(
      run,
      targets.filter((host) => !late.has(host)),
      nodes,
      reader
    );
    const unsaid = [...nodes.unanswered].find(([host]) => step.open.has(host));
    return unsaid === undefined ? (silence ?? unheard) : { pack: 'supervision', silent: unsaid[1] };
  }

  /** Reads these hosts for what comes next. Those that have had no answer for too long have failed. */
  async function look(
    run: BackRun | Idle,
    name: Back,
    hosts: string[],
    reader: NodeReader,
    until?: number
  ): Promise<Nodes | Silent> {
    const judged = new Set(name === 'stop' ? hosts : []);
    const nodes = await read(run, name, hosts, reader, judged, until);
    failMute(
      run.step,
      overdue(run, hosts, nodes, () => false)
    );
    return nodes;
  }

  /** The step `name` on these hosts, once they are read, or null when none of them needs it. */
  async function lookAt(
    run: BackRun | Idle,
    name: 'stop' | 'resume',
    hosts: string[],
    reader: NodeReader
  ): Promise<Next | Silent | null> {
    const { plan, step, until } = run;
    const nodes = await look(run, name, hosts, reader, halfOf(run));
    if ('silent' in nodes) return nodes;
    const next = nextUnder(
      hosts.filter((host) => !step.failed.has(host)),
      step
    );
    const opened = { plan, name, at: now(), step: next, until };
    const unfound = await findJobs(opened, nodes);
    const targets = settle(opened, nodes, [...next.open.keys()], unfound);
    // It has a note no more: a server that takes over goes on with it.
    for (const host of next.open.keys()) next.marks.delete(host);
    if (isOver(next)) return null;
    return { name, step: next, send: (begun) => send(begun, targets, nodes, reader) };
  }

  /** What comes after this step, or after none: the nodes say it. */
  async function lookAhead(run: BackRun | Idle, reader: NodeReader): Promise<Next | Silent> {
    const { plan, name, step } = run;
    if (name === 'stop') markEnded(step);
    if (name !== 'resume') {
      const passed = name === 'probe' ? [...step.took] : [];
      const toStop = passed.length > 0 ? await lookAt(run, 'stop', passed, reader) : null;
      if (toStop !== null) return toStop;

      // Among them, those whose pass is too old by now.
      const left = undecided(plan, step);
      if (left.length > 0) {
        const next = nextUnder(left, step);
        return { name: 'probe', step: next, send: (begun) => goOn(begun, reader) };
      }

      const gone = await reader.slurmGone(plan);
      const drained = plan.drained.filter((host) => !step.failed.has(host));
      if (gone !== null) failGone(step, drained, gone);
      else if (drained.length > 0) {
        const toResume = await lookAt(run, 'resume', drained, reader);
        if (toResume !== null) return toResume;
      }
    }

    // Those that failed are not back, whatever the packs say of them.
    const hosts = [...new Set([...plan.maintained, ...plan.drained])].filter(
      (host) => !step.failed.has(host)
    );
    if (hosts.length === 0) return { name: null, out: new Map() };
    // With nothing drained, the return changes nothing in Slurm.
    const nodes = await look(run, plan.drained.length > 0 ? 'resume' : 'stop', hosts, reader);
    if ('silent' in nodes) return nodes;
    const unsaid = [...nodes.unanswered].find(([host]) => !step.failed.has(host));
    if (unsaid !== undefined) return { pack: 'supervision', silent: unsaid[1] };
    return { name: null, out: notBack(plan, nodes) };
  }

  /** The site has no Slurm any more: these nodes stay drained. */
  function failGone(step: BackUnder, hosts: string[], gone: string): void {
    for (const host of hosts) {
      step.marks.delete(host);
      fail(step, host, `not resumed, ${gone}`);
    }
  }

  /**
   * Closes the step, if any, and opens the next one, or finishes the plan, in one write. A pack that
   * does not say what comes next only leaves the step to open: the one that is over is closed. The
   * probes stay open, or nobody would know how old their passes are.
   */
  async function moveOn(
    run: BackRun | Idle,
    reader: NodeReader
  ): Promise<{ silence: Silent | null; next: BackRun | null }> {
    const { plan, step, until } = run;
    const failedBefore = new Set(plan.failed);
    const ahead = await lookAhead(run, reader);
    const silence = 'silent' in ahead ? ahead : null;
    const nothing = { silence, next: null };
    if (silence !== null && (run.name === null || run.name === 'probe')) return nothing;

    const at = now();
    let saved: PlanRow | null = null;
    const action = run.name === null ? 'plan.finish' : AUDITED[run.name];
    await steps.audited(plan, action, async (rows) => {
      const row = await steps.rowOf(rows, plan.id, plan.step);
      if (row === null || !row.returning) return null;
      if (run.name !== null) {
        const entry = backEntry(row, run, at);
        if (entry !== null) await rows.addEntry(entry);
      }
      let said = '';
      if ('silent' in ahead || ahead.name !== null) {
        const opened = 'silent' in ahead ? null : { name: ahead.name, at };
        // The first step that opens: the packs may have kept the end waiting until now.
        const isFirst = opened !== null && run.name === null && !hasBegun(row);
        saved = movedOn(isFirst ? { ...row, returningAt: at } : row, step, opened);
        await rows.savePlan(saved);
        const failed = [...step.failed.keys()].filter((host) => !failedBefore.has(host)).length;
        if (failed > 0) said = `, ${failed} failed`;
      } else {
        saved = finished(row, step, ahead.out);
        await rows.savePlan(saved);
        const entry = lastEntry(saved, step, ahead.out, at);
        if (entry !== null) await rows.addEntry(entry);
        await rows.freePlans(row.id, at);
        const { state, held } = saved;
        said = held.length === 0 ? `, ${state}` : `, ${state}, ${held.length} held`;
      }
      await rows.moveRevision();
      return run.name === null && saved.returning ? null : row.id + said;
    });
    known.delete(plan.id);
    if (!('silent' in ahead) && ahead.name === null) steps.forget(plan);
    if (saved === null || 'silent' in ahead || ahead.name === null) return nothing;
    const next = { plan: saved, name: ahead.name, at, step: ahead.step, until };
    known.set(plan.id, { term: lease.term(), run: next });
    return { silence: await ahead.send(next), next };
  }

  /** Brings back the nodes of a plan that returns, or whose end is due, as far as the packs answer. */
  return async (plan: PlanRow, reader: NodeReader): Promise<void> => {
    const row = plan.returning ? plan : await begin(plan);
    if (row === null) return;
    await steps.look(row, async () => {
      let run: BackRun | Idle | null = runOf(row, now() + CALLS_MS);
      let silence: Silent | null = null;
      if (run.name !== null) {
        const at = now();
        silence = await goOn(run, reader);
        if (!hasBegun(row) && isHeard(run.step)) await beginAt(row, at);
      }
      while (run !== null && isOver(run.step) && !stop.aborted) {
        const moved = await moveOn(run, reader);
        silence = moved.silence;
        run = moved.next;
      }
      steps.sayWaiting(row, 'return', silence);
    });
  };
}
