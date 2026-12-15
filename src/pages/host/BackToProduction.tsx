// The Back to production card (spec section 7): the facts of how the host was taken out, then the
// steps back, each with its state, its reason and its button, and the run of the steps left.
import {
  Badge,
  Button,
  Card,
  ProgressBar,
  RelativeTime,
  Spinner,
  StackedList,
} from '@sckyzo/cosmos-react';
import { Check, CircleX } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { focusHeading, focusIfLost, focusIsLost } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { menuLabel, type DirectKey } from '../../components/actionAsks';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import type { HostDialog } from './HostActionDialogs';
import {
  noFreshData,
  runBlockedReason,
  type RunStepId,
  stepsDone,
  type HostInput,
  type ProductionFact,
  type ProductionStep,
  type StepId,
} from './production';

/** The run the page holds, as the card needs to see it. */
export type CardRun = { kind: 'back' | 'takeOut'; step: RunStepId | null } | null;

const TITLES: Record<StepId, string> = {
  record: 'Repair it, then write down what was done',
  probe: 'Probe now: every probe passes',
  ack: 'Acknowledge the error',
  endMaint: 'End maintenance',
  resume: 'Resume in Slurm',
};

// What a step says while its job runs.
const WHILE_RUNNING: Record<Exclude<StepId, 'record'>, string> = {
  probe: 'Probing…',
  ack: 'Acknowledging…',
  endMaint: 'Ending maintenance…',
  resume: 'Resuming…',
};

type StepButton = { label: string; dialog: HostDialog } | { label: string; direct: DirectKey };

const BUTTONS: Record<StepId, StepButton> = {
  record: { label: menuLabel('note'), dialog: 'note' },
  probe: { label: menuLabel('probe'), direct: 'probe' },
  ack: { label: menuLabel('ack'), dialog: 'ack' },
  endMaint: { label: menuLabel('maintStop'), dialog: 'maintStop' },
  resume: { label: menuLabel('resume'), direct: 'resume' },
};

const STATE_WORDS: Record<ProductionStep['state'], string> = {
  done: 'Done',
  todo: 'To do',
  blocked: 'Blocked',
  unknown: 'Unknown',
  failed: 'Failed',
};

const SUGGESTIONS = {
  drain: {
    text: 'Still takes jobs. Drain it before the repair.',
    label: menuLabel('drain'),
    dialog: 'drain',
  },
  maintStart: {
    text: 'Not in maintenance. Starting it keeps the probe loop away during the repair.',
    label: menuLabel('maintStart'),
    dialog: 'maintStart',
  },
} as const;

const selectNow = (s: Snapshot) => s.now;

// Cosmos colors a mark through a badge: `success` for what is ticked, `danger` for a red mark.
function Mark({ children, tone }: { children: ReactNode; tone?: 'success' | 'danger' }) {
  if (tone !== undefined)
    return (
      <Badge size="sm" intent={tone}>
        {children}
      </Badge>
    );
  return <span className="inline-flex size-6 items-center justify-center">{children}</span>;
}

/**
 * The card, shown while the host is out of production. `onOpen` asks the page for a dialog with
 * the clicked button as the place the focus goes back to; `onDirect` sends an action that asks
 * nothing. `running` is the run the page holds: while a Back to production run goes, Run turns
 * into Stop, and the step in flight shows its spinner.
 */
export function BackToProduction({
  input,
  steps,
  facts,
  suggestions,
  running,
  onOpen,
  onDirect,
  onRun,
  onStop,
  headingRef,
}: {
  input: HostInput;
  steps: ProductionStep[];
  facts: ProductionFact[];
  suggestions: ('drain' | 'maintStart')[];
  running: CardRun;
  onOpen: (kind: HostDialog, returnFocus: RefObject<HTMLElement | null>) => void;
  onDirect: (key: DirectKey) => void;
  onRun: () => void;
  onStop: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const titleId = useId();
  const reasonId = useId();
  const reasonBase = useId();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const when = (t: number) => formatWhen(t, now, timeZone);
  const ago = (t: number) => <RelativeTime value={t} now={now} />;
  const { host, supervision } = input.detail;
  const done = stepsDone(steps);
  const going = running?.kind === 'back';
  const blocked = runBlockedReason(steps, running?.kind === 'takeOut');
  const next = steps.find((s) => s.state !== 'done');
  const section = useRef<HTMLElement>(null);
  const pending = useRef<StepId | null>(null);
  const stateAtClick = useRef<ProductionStep['state'] | null>(null);

  // Where the focus goes when the button of a step is gone: the button of the next step that has
  // one, else Run, else the card's heading. Read from the page when it is needed.
  const stepButton = (id: StepId) =>
    section.current?.querySelector<HTMLElement>(`[data-step-button="${id}"]`) ?? null;
  const focusAfter = (id: StepId): HTMLElement | null => {
    const order = steps.map((s) => s.id);
    const later = [...order.slice(order.indexOf(id) + 1), ...order.slice(0, order.indexOf(id))];
    for (const other of later) {
      const button = stepButton(other);
      if (button !== null && !(button as HTMLButtonElement).disabled) return button;
    }
    return (
      section.current?.querySelector<HTMLElement>('[data-run]:not(:disabled)') ??
      section.current?.querySelector<HTMLElement>('h2') ??
      null
    );
  };
  const returnFocusFor = (id: StepId): RefObject<HTMLElement | null> => ({
    get current() {
      return stepButton(id) ?? focusAfter(id);
    },
    set current(_) {},
  });

  // An action that asks nothing has no dialog to give the focus back: when its step is done and
  // its button goes, the focus would fall to the page, so it moves on.
  useEffect(() => {
    const id = pending.current;
    if (id === null) return;
    const button = stepButton(id);
    if (button !== null) {
      // The button stays: the action failed, or the step is not done yet. Once the focus has left
      // it, or the step is no longer what was clicked, the page owns the focus again.
      if (
        document.activeElement !== button ||
        stateAtClick.current !== steps.find((s) => s.id === id)?.state
      ) {
        pending.current = null;
      }
      return;
    }
    pending.current = null;
    if (focusIsLost()) focusAfter(id)?.focus();
  });

  // Stop, while a run goes: when the run ends with the focus on it, the focus goes to Run, else
  // to the card's heading. When the card goes with it, the host back in production, the page's
  // heading takes it. React calls the ref's cleanup as Stop leaves, while it still has the focus.
  const stopHadFocus = useRef(false);
  const stopRef = useCallback((stop: HTMLButtonElement | null) => {
    if (stop === null) return;
    return () => {
      stopHadFocus.current = document.activeElement === stop;
    };
  }, []);
  useEffect(() => {
    if (!stopHadFocus.current) return;
    stopHadFocus.current = false;
    if (!focusIsLost()) return;
    const run = section.current?.querySelector<HTMLElement>('[data-run]:not(:disabled)');
    if (run) run.focus();
    else focusHeading(section.current?.querySelector<HTMLElement>('h2'));
  });
  useEffect(
    () => () => {
      if (stopHadFocus.current) focusIfLost();
    },
    []
  );

  const factOf = (
    fact: ProductionFact
  ): { key: string; mark: ReactNode; text: ReactNode; tone: 'success' | 'danger' } => {
    switch (fact.kind) {
      case 'drained':
        return {
          key: 'drained',
          tone: 'success',
          mark: <Check className="size-4" aria-label="Done" />,
          text: (
            <>
              Drained in Slurm{fact.at !== null && <> {ago(fact.at)}</>}
              {fact.by !== null && ` by ${fact.by}`}
              {fact.reason !== '' && `: ${fact.reason}`}
            </>
          ),
        };
      case 'down':
        return {
          key: 'down',
          tone: 'danger',
          mark: <CircleX className="size-4" aria-label="Down" />,
          text: (
            <>
              Down in Slurm{fact.at !== null && ` since ${when(fact.at)}`}
              {fact.reason !== '' && `: ${fact.reason}`}
            </>
          ),
        };
      case 'maintenance':
        return {
          key: 'maintenance',
          tone: 'success',
          mark: <Check className="size-4" aria-label="Done" />,
          text: `In maintenance since ${when(fact.since)} by ${fact.by}: ${fact.reason}`,
        };
    }
  };

  const reasonOf = (step: ProductionStep): ReactNode => {
    switch (step.state) {
      case 'done':
        if (step.id === 'record' && step.record !== undefined) {
          const { record } = step;
          return (
            <>
              Written {ago(record.at)} by {record.by}: {record.text}{' '}
              <Badge size="sm">{record.kind === 'note' ? 'note' : 'logbook entry'}</Badge>
            </>
          );
        }
        if (step.id === 'probe') return 'Every probe passes';
        if (step.id === 'ack') return 'No latched error';
        if (step.id === 'endMaint') return 'Not in maintenance';
        return host.slurm === null ? null : (
          <>
            <NodeStateBadge layer="slurm" state={host.slurm} /> in Slurm
          </>
        );
      case 'blocked':
        return step.blockedBy;
      case 'unknown':
        return step.stale === undefined
          ? null
          : noFreshData(step.stale.pack, step.stale.since, when);
      case 'failed': {
        const failing = step.failing ?? [];
        const checks = failing.map((p, i) => (
          <span key={p.id}>
            {i > 0 && ', '}
            {p.label} (<span className="font-mono">{p.id}</span>)
          </span>
        ));
        return (
          <>
            {checks} still {failing.length === 1 ? 'fails' : 'fail'}
            {supervision.lastProbe !== null && <>, {ago(supervision.lastProbe)}</>}
          </>
        );
      }
      case 'todo':
        return step.hint ?? null;
    }
  };

  return (
    <section ref={section} aria-labelledby={titleId}>
      <Card padding="none">
        <Card.Header>
          <div className="flex w-full flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-base font-semibold">
                  Back to production
                </h2>
                <p className="text-sm text-(--color-text-secondary)">
                  {`${done} of ${steps.length} done`}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {going ? (
                  <Button ref={stopRef} variant="secondary" size="sm" onClick={onStop}>
                    Stop
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    data-run
                    disabled={blocked !== null}
                    aria-describedby={blocked === null ? undefined : reasonId}
                    onClick={onRun}
                  >
                    Run the remaining steps
                  </Button>
                )}
                {!going && blocked !== null && (
                  <p id={reasonId} className="text-xs text-(--color-text-secondary)">
                    {blocked}
                  </p>
                )}
              </div>
            </div>
            <ProgressBar aria-label="Steps done" size="sm" value={done} max={steps.length} />
          </div>
        </Card.Header>
        <Card.Body className="flex flex-col gap-3">
          {(facts.length > 0 || suggestions.length > 0) && (
            <StackedList aria-label="How it was taken out">
              {facts.map((fact) => {
                const { key, mark, text, tone } = factOf(fact);
                return (
                  <StackedList.Item key={key} rank={<Mark tone={tone}>{mark}</Mark>} title={text} />
                );
              })}
              {suggestions.map((key) => {
                const s = SUGGESTIONS[key];
                return (
                  <StackedList.Item
                    key={key}
                    title={s.text}
                    trailing={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={(e) => onOpen(s.dialog, { current: e.currentTarget })}
                      >
                        {s.label}
                      </Button>
                    }
                  />
                );
              })}
            </StackedList>
          )}
          <StackedList aria-label="Steps">
            {steps.map((step, i) => {
              const inFlight = going && running.step === step.id;
              const button = BUTTONS[step.id];
              // The step in flight keeps its button, disabled and described by what it does.
              const disabled = inFlight || step.state === 'blocked' || step.state === 'unknown';
              const isNext = step === next && (step.state === 'todo' || step.state === 'failed');
              return (
                <StackedList.Item
                  key={step.id}
                  rank={
                    <span aria-hidden="true">
                      <Mark>
                        {inFlight ? (
                          <span aria-hidden="true">
                            <Spinner size="sm" />
                          </span>
                        ) : step.state === 'done' ? (
                          <Check className="size-4" />
                        ) : step.state === 'failed' ? (
                          <CircleX className="size-4" />
                        ) : (
                          <span className="text-sm text-(--color-text-secondary)">{i + 1}</span>
                        )}
                      </Mark>
                    </span>
                  }
                  title={
                    <>
                      <span className="sr-only">{`Step ${i + 1}: `}</span>
                      {TITLES[step.id]}
                    </>
                  }
                  badge={
                    inFlight ? (
                      <Badge size="sm" intent="brand">
                        Running
                      </Badge>
                    ) : (
                      <Badge
                        size="sm"
                        intent={step.state === 'failed' ? 'danger' : isNext ? 'brand' : 'neutral'}
                      >
                        {isNext && step.state === 'todo' ? 'Next' : STATE_WORDS[step.state]}
                      </Badge>
                    )
                  }
                  description={
                    <span id={`${reasonBase}-${step.id}`}>
                      {inFlight && step.id !== 'record' ? WHILE_RUNNING[step.id] : reasonOf(step)}
                    </span>
                  }
                  trailing={
                    step.state === 'done' ? undefined : (
                      <Button
                        variant="secondary"
                        size="sm"
                        data-step-button={step.id}
                        disabled={disabled}
                        aria-describedby={disabled ? `${reasonBase}-${step.id}` : undefined}
                        onClick={() => {
                          if ('dialog' in button) onOpen(button.dialog, returnFocusFor(step.id));
                          else {
                            pending.current = step.id;
                            stateAtClick.current = step.state;
                            onDirect(button.direct);
                          }
                        }}
                      >
                        {button.label}
                      </Button>
                    )
                  }
                />
              );
            })}
          </StackedList>
        </Card.Body>
      </Card>
    </section>
  );
}
