// The run of Back to production or of Take out of production. The page owns it,
// so a change of section does not end it. On each snapshot it asks the pure reducer of production.ts what
// to do, and sends one step at a time through the one gate of `useRunAction`.
import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';
import { useRole } from '../../app/role';
import {
  DIRECT_ASKS,
  REASON_ASKS,
  actionToast,
  requestOf,
  type DirectAsk,
  type ReasonAsk,
} from '../../components/actionAsks';
import { useRunAction } from '../../components/useRunAction';
import type { Snapshot } from '../../data/model';
import { TAKE_OUT_OF_PRODUCTION } from '../../data/actionNames';
import { productionOf, type HostDetailInput, type Production } from '../../data/production';
import { selectSnapshot, useSnapshot } from '../../data/source';
import {
  TAKE_OUT_STEPS,
  nextRunMove,
  stoppedAt,
  type Run,
  type RunStep,
  type RunStepId,
} from './production';

export interface RunView {
  kind: 'back' | 'takeOut';
  /** false once the run has ended: `message` is then its last status. */
  going: boolean;
  /** Whether it ended with every step done, not on a stop. */
  done: boolean;
  /** The step in flight; null once the run has ended. */
  step: RunStepId | null;
  message: string;
}

export interface StepRun {
  /** The run going, or the last status of the one that ended; null with neither. */
  view: RunView | null;
  /** Starts a run, one at a time. `reason` goes to every step but Probe now. */
  start(kind: 'back' | 'takeOut', reason: string): void;
  /** Ends the run once the step in flight is over. */
  stop(): void;
}

/**
 * Who started a run: their `runAction` signs the journal as them, and still checks the role as of
 * now.
 */
interface Starter {
  user: string;
  runAction: ReturnType<typeof useRunAction>;
}

/** What each step sends, under the name its toast, the run's line and its stops give it. */
const STEP_ASKS = {
  probe: DIRECT_ASKS.probe,
  ack: REASON_ASKS.ack,
  endMaint: REASON_ASKS.maintStop,
  resume: DIRECT_ASKS.resume,
  drain: REASON_ASKS.drain,
  maintStart: REASON_ASKS.maintStart,
} satisfies Record<RunStepId, DirectAsk | ReasonAsk>;

// A take-out is one entry, under its own name: its Drain carries it, and Start maintenance writes none.
const JOURNAL_AS: Partial<Record<RunStepId, string | null>> = {
  drain: TAKE_OUT_OF_PRODUCTION,
  maintStart: null,
};

/** What an ended run's message stays on: the production state and the steps done. */
interface Mark {
  state: Production['state'];
  /** Of the steps back, the ones the run sends. */
  done: number;
}

const sameMark = (a: Mark, b: Mark) => a.state === b.state && a.done === b.done;

/** What the run reads of a snapshot: the snapshot, the steps back from it, and how to send. */
interface Seen {
  snapshot: Snapshot;
  host: string;
  steps: readonly RunStep[];
  mark: Mark;
  /**
   * Sends a step for `by`: the step's job id; the pack's message when it refused; null when nothing
   * was sent.
   */
  send(
    by: Starter,
    host: string,
    step: RunStepId,
    reason: string,
    kind: Run['kind']
  ): { job: string } | { refused: string } | null;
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
    /** The host the run started on: it acts on that one, whatever the page reads next. */
    host: string;
    reason: string;
    total: number;
    by: Starter;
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
    if (shown?.going && shown.step === id && shown.message === message) {
      return;
    }
    set({ view: { kind: run.kind, going: true, done: false, step: id, message }, on: null });
  }

  function end(s: Seen, message: string | null, done = false) {
    const { run } = going!;
    going = null;
    set(
      message === null
        ? { view: null, on: null }
        : { view: { kind: run.kind, going: false, done, step: null, message }, on: s.mark }
    );
  }

  // `observe` runs from an effect, so only while the hook is mounted; `start` checks it itself.
  function play(s: Seen) {
    if (going === null) return;
    // The snapshot a job was sent from does not list it: only a newer one tells of it.
    if (going.run.job !== null && going.sentFrom === s.snapshot) return;
    // A pack that never answered has no refresh period: nothing to wait for.
    const refresh = {
      supervision: s.snapshot.sources.supervision.refresh ?? 0,
      slurm: s.snapshot.sources.slurm.refresh ?? 0,
    };
    for (;;) {
      const { run } = going;
      const steps = stepsOf(run, s);
      const move = nextRunMove(run, steps, s.snapshot.actions, s.snapshot.now, refresh);
      switch (move.move) {
        case 'wait':
          return show(s);
        case 'advance':
          going.run = { ...run, index: run.index + 1, job: null };
          continue;
        case 'send': {
          const sentNow = s.send(going.by, going.host, move.step, going.reason, going.run.kind);
          // The role can no longer act: nothing more goes, and the page lock takes the page.
          if (sentNow === null) return end(s, null);
          if ('refused' in sentNow) {
            const at = { id: move.step, number: numberOf(steps, move.step) };
            return end(s, stoppedAt(run.kind, at, sentNow.refused));
          }
          going.run = { ...run, job: { id: sentNow.job, sentAt: s.snapshot.now } };
          going.sentFrom = s.snapshot;
          return show(s);
        }
        case 'stop':
          return end(s, move.message);
        case 'done': {
          const message =
            run.kind === 'back'
              ? `${going.host} is back in production`
              : `${going.host} is out of production`;
          toast.success(message);
          return end(s, message, true);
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
    start(kind: 'back' | 'takeOut', reason: string, by: Starter) {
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
        host: seen.host,
        reason,
        total: steps.at(-1)?.number ?? 0,
        by,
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

/**
 * The page's run. `input` is the page's, `backSteps` the run steps from it (`runStepsOf`). A
 * refusal stops the run with the pack's message. An ended run's message stays until the next run,
 * or until the production state or the number of steps done changes.
 */
export function useStepRun(input: HostDetailInput, backSteps: readonly RunStep[]): StepRun {
  const runAction = useRunAction();
  const { user } = useRole();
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
      send(by, on, step, reason, kind) {
        const hosts = [on];
        const refusal: { message?: string } = {};
        const job = by.runAction(
          actionToast(STEP_ASKS[step].name, hosts),
          {
            ...requestOf(STEP_ASKS[step], hosts, by.user, reason),
            // Only a take-out is one entry: a back run's Drain is journaled as itself.
            ...(kind === 'takeOut' ? { journalAs: JOURNAL_AS[step] } : {}),
          },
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
  const start = useCallback<StepRun['start']>(
    (kind, reason) => runner.start(kind, reason, { user, runAction }),
    [runner, runAction, user]
  );
  return { view: ended ? null : view, start, stop: runner.stop };
}
