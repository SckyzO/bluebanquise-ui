// The run of Back to production or of Take out of production (spec section 7). The page owns it,
// so a tab switch does not end it. On each snapshot it asks the pure reducer of production.ts what
// to do, and sends one step at a time through the one gate of `useRunAction`.
import { toast } from '@sckyzo/cosmos-react';
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';
import { DIRECT_ASKS, REASON_ASKS, actionToast } from '../../components/actionAsks';
import { useRunAction } from '../../components/useRunAction';
import type { Snapshot } from '../../data/model';
import { useActions, useSnapshot, type Actions } from '../../data/source';
import {
  TAKE_OUT_STEPS,
  nextRunMove,
  productionOf,
  type PackInput,
  type Production,
  type Run,
  type RunStep,
  type RunStepId,
} from './production';

export interface RunView {
  kind: 'back' | 'takeOut';
  /** false once the run has ended: `message` is then its last status. */
  going: boolean;
  /** The step in flight; null once the run has ended. */
  step: RunStepId | null;
  /** The place in the list of the step the run is at ("step 2"), and of the last step. */
  number: number;
  total: number;
  message: string;
}

export interface StepRun {
  /** The run going, or the last status of the one that ended; null with neither. */
  view: RunView | null;
  /** Starts a run, one at a time. `reason` goes to the steps that take one. */
  start(kind: 'back' | 'takeOut', reason: string | null): void;
  /** Ends the run once the step in flight is over. */
  stop(): void;
}

/** What each step sends, under the name its toast, the run's line and its stops give it. */
const STEP_ASKS: Record<
  RunStepId,
  { name: string; send(act: Actions, hosts: string[], reason: string): string }
> = {
  probe: DIRECT_ASKS.probe,
  ack: REASON_ASKS.ack,
  endMaint: REASON_ASKS.maintStop,
  resume: DIRECT_ASKS.resume,
  drain: REASON_ASKS.drain,
  maintStart: REASON_ASKS.maintStart,
};

/** What an ended run's message stays on: the production state and the steps done. */
interface Mark {
  state: Production['state'];
  /** Of steps 2 to 5, the ones the run reads. */
  done: number;
}

const sameMark = (a: Mark, b: Mark) => a.state === b.state && a.done === b.done;

/** What the run reads of a snapshot: the snapshot, the steps back from it, and how to send. */
interface Seen {
  snapshot: Snapshot;
  host: string;
  steps: readonly RunStep[];
  mark: Mark;
  /** The step's job id; the pack's message when it refused; null when nothing was sent. */
  send(step: RunStepId, reason: string | null): { job: string } | { refused: string } | null;
}

interface RunState {
  view: RunView | null;
  /** The state an ended run's message stays on. */
  on: Mark | null;
}

/**
 * The run, kept out of React's state: it moves on each snapshot, from an effect, and the page reads
 * its view through `get` and `subscribe`.
 */
function createRunner() {
  let state: RunState = { view: null, on: null };
  const listeners = new Set<() => void>();
  // An unmounted hook sends nothing, even from a handler kept from before.
  let alive = false;
  let seen: Seen | null = null;
  let going: {
    run: Run;
    reason: string | null;
    total: number;
    /** The snapshot the job in flight was sent from. */
    sentFrom: Snapshot | null;
  } | null = null;

  const set = (next: RunState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const stepsOf = (run: Run, s: Seen) => (run.kind === 'back' ? s.steps : TAKE_OUT_STEPS);
  const numberOf = (steps: readonly RunStep[], id: RunStepId | undefined) =>
    steps.find((step) => step.id === id)?.number ?? 0;

  function show(s: Seen) {
    const { run, total } = going!;
    const id = run.ids[run.index]!;
    const number = numberOf(stepsOf(run, s), id);
    const { name } = STEP_ASKS[id];
    const message =
      run.kind === 'back'
        ? `Back to production: step ${number} of ${total}, ${name}…`
        : `Taking out of production: ${name}…`;
    const shown = state.view;
    if (shown?.going && shown.step === id && shown.number === number && shown.message === message) {
      return;
    }
    set({ view: { kind: run.kind, going: true, step: id, number, total, message }, on: null });
  }

  function end(s: Seen, message: string | null, number: number) {
    const { run, total } = going!;
    going = null;
    set(
      message === null
        ? { view: null, on: null }
        : { view: { kind: run.kind, going: false, step: null, number, total, message }, on: s.mark }
    );
  }

  // `observe` runs from an effect, so only while the hook is mounted; `start` checks it itself.
  function play(s: Seen) {
    if (going === null) return;
    // The snapshot a job was sent from does not list it: only a newer one tells of it.
    if (going.run.job !== null && going.sentFrom === s.snapshot) return;
    const refresh = {
      supervision: s.snapshot.sources.supervision.refresh,
      slurm: s.snapshot.sources.slurm.refresh,
    };
    for (;;) {
      const { run } = going;
      const id = run.ids[run.index];
      let steps = stepsOf(run, s);
      // A job the run sent and no longer sees (a reset of the cluster, the job cap): the run can
      // no longer tell the step's state from its own work, so a step that reads done does not
      // move it on. The reducer then says it lost track.
      const sent = run.job;
      if (sent !== null && !s.snapshot.actions.some((j) => j.id === sent.id)) {
        steps = steps.map((step) => (step.id === id ? { ...step, done: false } : step));
      }
      const move = nextRunMove(run, steps, s.snapshot.actions, s.snapshot.now, refresh);
      switch (move.move) {
        case 'wait':
          return show(s);
        case 'advance':
          going.run = { ...run, index: run.index + 1, job: null };
          continue;
        case 'send': {
          const sentNow = s.send(move.step, going.reason);
          // The role can no longer act: nothing more goes, and the page lock takes the page.
          if (sentNow === null) return end(s, null, 0);
          if ('refused' in sentNow) {
            // Worded as the reducer words a stop: where, then the pack's own message.
            const number = numberOf(steps, move.step);
            const where = run.kind === 'back' ? `step ${number}` : STEP_ASKS[move.step].name;
            return end(s, `Stopped at ${where}: ${sentNow.refused}`, number);
          }
          going.run = { ...run, job: { id: sentNow.job, sentAt: s.snapshot.now } };
          going.sentFrom = s.snapshot;
          return show(s);
        }
        case 'stop':
          return end(s, move.message, numberOf(steps, id));
        case 'done': {
          const message =
            run.kind === 'back'
              ? `${s.host} is back in production`
              : `${s.host} is out of production`;
          toast.success(message);
          return end(s, message, going.total);
        }
      }
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: () => state,
    attach() {
      alive = true;
    },
    detach() {
      alive = false;
    },
    /** A new snapshot: an ended run's message goes once its state changed; a run moves on. */
    observe(s: Seen) {
      seen = s;
      if (going !== null) play(s);
      else if (state.on !== null && !sameMark(state.on, s.mark)) set({ view: null, on: null });
    },
    start(kind: 'back' | 'takeOut', reason: string | null) {
      // One run at a time on a page.
      if (!alive || seen === null || going !== null) return;
      const steps = kind === 'back' ? seen.steps : TAKE_OUT_STEPS;
      going = {
        // The steps left now: the run sends no step it was not asked for.
        run: {
          kind,
          ids: steps.filter((step) => !step.done).map((step) => step.id),
          index: 0,
          job: null,
          stopping: false,
        },
        reason,
        total: steps.at(-1)?.number ?? 0,
        sentFrom: null,
      };
      play(seen);
    },
    stop() {
      if (going === null || going.run.stopping) return;
      going.run = { ...going.run, stopping: true };
      if (seen !== null) play(seen);
    },
  };
}

const selectSnapshot = (s: Snapshot) => s;

/**
 * The page's run. `input` is the page's, `backSteps` steps 2 to 5 from it (`runStepsOf`). A
 * refusal stops the run with the pack's message. An ended run's message stays until the next run,
 * or until the production state or the number of steps done changes.
 */
export function useStepRun(input: PackInput, backSteps: readonly RunStep[]): StepRun {
  const act = useActions();
  const runAction = useRunAction();
  const snapshot = useSnapshot(selectSnapshot);
  const [runner] = useState(createRunner);
  const { view, on } = useSyncExternalStore(runner.subscribe, runner.get);
  const host = input.detail.host.name;
  const mark: Mark = {
    state: productionOf(input).state,
    done: backSteps.filter((step) => step.done).length,
  };

  const observe = useEffectEvent((s: Snapshot) =>
    runner.observe({
      snapshot: s,
      host,
      steps: backSteps,
      mark,
      send(step, reason) {
        const { name, send } = STEP_ASKS[step];
        const hosts = [host];
        const refusal: { message?: string } = {};
        const job = runAction(
          actionToast(name, hosts),
          () => send(act, hosts, reason ?? ''),
          (message) => {
            refusal.message = message;
          }
        );
        if (job !== null) return { job };
        return refusal.message === undefined ? null : { refused: refusal.message };
      },
    })
  );
  useEffect(() => {
    runner.attach();
    return () => runner.detach();
  }, [runner]);
  useEffect(() => {
    observe(snapshot);
  }, [snapshot]);

  // The state moved on since the run ended: its message goes at once, before the effect drops it.
  const ended = on !== null && !sameMark(on, mark);
  return { view: ended ? null : view, start: runner.start, stop: runner.stop };
}
