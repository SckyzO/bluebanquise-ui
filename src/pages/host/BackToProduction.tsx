// The Back to production card (spec section 7): the facts of how the host was taken out, then the
// steps back, each with its state, its reason and its button, and the run of the steps left.
import { Badge, Button, Card, ProgressBar, RelativeTime, Spinner } from '@sckyzo/cosmos-react';
import {
  Check,
  CirclePause,
  CirclePlay,
  Lightbulb,
  MessageSquare,
  NotebookPen,
  RefreshCw,
  Square,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { focusHeading, focusIfLost, focusIsLost } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { StepMark, type StepMarkTone } from '../../components/StepMark';
import { menuLabel } from '../../components/actionAsks';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import type { HostDialog } from './HostActionDialogs';
import {
  noFreshData,
  runBlockedReason,
  slurmReasonParts,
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
  drain: 'Drain it in Slurm',
  record: 'Repair it, then write down what was done',
  probe: 'Probe now: every probe passes',
  ack: 'Acknowledge the error',
  endMaint: 'End maintenance',
  resume: 'Resume in Slurm',
};

// What step 1 says while it is to do, as the mockup words it: what counts as the record.
const RECORD_LINE = 'A note, or a logbook entry (part, serial, ticket)';

// What a step says while its job runs.
const WHILE_RUNNING: Record<Exclude<StepId, 'record'>, string> = {
  drain: 'Draining…',
  probe: 'Probing…',
  ack: 'Acknowledging…',
  endMaint: 'Ending maintenance…',
  resume: 'Resuming…',
};

// Probe now is the one step that asks nothing: it changes nothing. Every other opens its dialog.
type StepButton = { label: string; icon: LucideIcon } & ({ dialog: HostDialog } | { probe: true });

// Each button has the icon of its action in the header and the Actions menu. Step 1 has two: a
// note or a logbook entry is a record.
const BUTTONS: Record<StepId, StepButton[]> = {
  drain: [{ label: menuLabel('drain'), icon: CirclePause, dialog: 'drain' }],
  record: [
    { label: menuLabel('note'), icon: MessageSquare, dialog: 'note' },
    { label: 'Logbook entry…', icon: NotebookPen, dialog: 'logbook' },
  ],
  probe: [{ label: menuLabel('probe'), icon: RefreshCw, probe: true }],
  ack: [{ label: menuLabel('ack'), icon: Check, dialog: 'ack' }],
  endMaint: [{ label: menuLabel('maintStop'), icon: Wrench, dialog: 'maintStop' }],
  resume: [{ label: menuLabel('resume'), icon: CirclePlay, dialog: 'resume' }],
};

// What a step's button does, to tell step 1's two apart.
const actionOf = (button: StepButton): string => ('dialog' in button ? button.dialog : 'probe');

// What a screen reader hears of a step's state, in its title: the mark only draws it.
const STATE_WORDS: Record<ProductionStep['state'], string> = {
  done: 'done',
  todo: 'to do',
  blocked: 'blocked',
  unknown: 'unknown',
  failed: 'failed',
};

const SUGGESTIONS = {
  maintStart: {
    text: 'Not in maintenance. Starting it keeps the probe loop away during the repair.',
    label: menuLabel('maintStart'),
    icon: Wrench,
    dialog: 'maintStart',
  },
} as const;

const selectNow = (s: Snapshot) => s.now;

/**
 * One row of the card, a fact, a suggestion or a step: its mark, its title and a line under it, and
 * its button. The mockup's checklist row, denser than a `StackedList` item (docs/cosmos-ports.md).
 * The space between the title and the line keeps the text whole for a copy and a search.
 */
function Row({
  mark,
  title,
  line,
  lineId,
  muted = false,
  danger = false,
  action,
}: {
  mark: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  lineId?: string;
  /** A row done: its title steps back. */
  muted?: boolean;
  /** A failed step: its line is red. */
  danger?: boolean;
  action?: ReactNode;
}) {
  return (
    <li className="py-row-8 grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-2.5">
      {mark}
      <div className="min-w-0">
        <span className={`block text-sm ${muted ? 'text-(--color-text-secondary)' : ''}`}>
          {title}
        </span>
        {line !== null && line !== undefined && (
          <>
            {' '}
            <span
              id={lineId}
              className={`mt-0.5 block text-xs ${danger ? 'text-red-700 dark:text-red-400' : 'text-(--color-text-secondary)'}`}
            >
              {line}
            </span>
          </>
        )}
      </div>
      {action}
    </li>
  );
}

// The lists of the card: a divider between rows, the color of a `StackedList`'s.
const LIST = 'divide-y divide-gray-100 dark:divide-white/5';

/**
 * The card, shown while the host is out of production. `onOpen` asks the page for a dialog with
 * the clicked button as the place the focus goes back to; `onProbe` sends Probe now, which asks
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
  onProbe,
  onRun,
  onStop,
  headingRef,
}: {
  input: HostInput;
  steps: ProductionStep[];
  facts: ProductionFact[];
  suggestions: 'maintStart'[];
  running: CardRun;
  onOpen: (kind: HostDialog, returnFocus: RefObject<HTMLElement | null>) => void;
  onProbe: () => void;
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
  const section = useRef<HTMLElement | null>(null);
  const pending = useRef<StepId | null>(null);
  const stateAtClick = useRef<ProductionStep['state'] | null>(null);

  // Where the focus goes when the button of a step is gone: the button of the next step that has
  // one, else Run, else the card's heading. Read from the page when it is needed. A step's first
  // button stands for it.
  const stepButton = (id: StepId, action?: string) =>
    section.current?.querySelector<HTMLElement>(
      `[data-step-button="${id}"]${action === undefined ? '' : `[data-step-action="${action}"]`}`
    ) ?? null;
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
  const returnFocusFor = (id: StepId, action: string): RefObject<HTMLElement | null> => ({
    get current() {
      return stepButton(id, action) ?? focusAfter(id);
    },
    set current(_) {},
  });

  // Probe now asks nothing, so no dialog gives the focus back: when its step is done and its button
  // goes, the focus would fall to the page, so it moves on.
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
  // to the card's heading. React calls the ref's cleanup as Stop leaves, while it still has the
  // focus.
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

  // When the card goes with the host back in production while it holds the focus, the page's
  // heading takes it: Stop as the run ends, or Resume…, which its dialog gave the focus back to
  // before Slurm showed the node back. React calls the ref's cleanup as the card leaves, while it
  // still has the focus.
  const hadFocus = useRef(false);
  const sectionRef = useCallback((el: HTMLElement | null) => {
    section.current = el;
    if (el === null) return;
    return () => {
      hadFocus.current = el.contains(document.activeElement);
      section.current = null;
    };
  }, []);
  useEffect(
    () => () => {
      if (hadFocus.current) focusIfLost();
    },
    []
  );

  // A fact says what was done, then when, by whom and why, on the line under it.
  const factOf = (
    fact: ProductionFact
  ): { key: string; tone: StepMarkTone; label: string; title: string; line: ReactNode } => {
    switch (fact.kind) {
      case 'drained': {
        const who = fact.by === null ? null : `by ${fact.by}`;
        const head = fact.at !== null || who !== null;
        return {
          key: 'drained',
          tone: 'done',
          label: 'Done',
          title: 'Drained in Slurm',
          line:
            !head && fact.reason === '' ? null : (
              <>
                {fact.at !== null && ago(fact.at)}
                {who !== null && `${fact.at !== null ? ' ' : ''}${who}`}
                {fact.reason !== '' && `${head ? ': ' : ''}${fact.reason}`}
              </>
            ),
        };
      }
      case 'down':
        return {
          key: 'down',
          tone: 'failed',
          label: 'Down',
          title: 'Down in Slurm',
          line:
            fact.at === null && fact.reason === ''
              ? null
              : [fact.at !== null ? `since ${when(fact.at)}` : '', fact.reason]
                  .filter((part) => part !== '')
                  .join(': '),
        };
      case 'maintenance':
        return {
          key: 'maintenance',
          tone: 'done',
          label: 'Done',
          title: 'In maintenance',
          line: `since ${when(fact.since)} by ${fact.by}: ${fact.reason}`,
        };
    }
  };

  const reasonOf = (step: ProductionStep): ReactNode => {
    switch (step.state) {
      case 'done':
        if (step.id === 'drain') {
          const { by, reason } = slurmReasonParts(host.slurmReason);
          const at = host.slurmReasonAt;
          return host.slurm === 'down' ? (
            <>
              Down{at !== null && ` since ${when(at)}`}
              {host.slurmReason !== '' && `: ${host.slurmReason}`}
            </>
          ) : (
            <>
              Drained{at !== null && <> {ago(at)}</>}
              {by !== null && ` by ${by}`}
              {reason !== '' && `: ${reason}`}
            </>
          );
        }
        if (step.id === 'record' && step.record !== undefined) {
          const { record } = step;
          return (
            <>
              Written {ago(record.at)} by {record.by}: {record.text}{' '}
              <Badge size="sm">{record.kind === 'note' ? 'note' : 'logbook entry'}</Badge>
            </>
          );
        }
        if (step.id === 'probe')
          return supervision.lastProbe === null ? (
            'Every check passed'
          ) : (
            <>Last pass {ago(supervision.lastProbe)}: every check passed</>
          );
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
        if (step.id === 'drain') {
          return supervision.probes.some((p) => p.ok === false && p.id === 'bmc')
            ? 'Still takes jobs: drain it before you touch the BMC'
            : 'Still takes jobs: drain it before the repair';
        }
        return step.hint ?? (step.id === 'record' ? RECORD_LINE : null);
    }
  };

  // The mark of a step: a tick once done, a spinner while the run has it, else its number, filled
  // with the accent for the next one and red when its last try failed.
  const markOf = (step: ProductionStep, n: number, inFlight: boolean, isNext: boolean) => {
    if (inFlight)
      return (
        <StepMark tone="todo">
          <Spinner size="xs" />
        </StepMark>
      );
    if (step.state === 'done')
      return (
        <StepMark tone="done">
          <Check className="size-3.5" strokeWidth={2.5} />
        </StepMark>
      );
    const tone: StepMarkTone = step.state === 'failed' ? 'failed' : isNext ? 'next' : 'todo';
    return <StepMark tone={tone}>{n}</StepMark>;
  };

  return (
    <section ref={sectionRef} aria-labelledby={titleId}>
      {/* Tinted with the accent, as the mockup sets the way back apart from the other cards. */}
      <Card padding="none" className="border-brand-500/30">
        <div className="bg-brand-500/5 p-3">
          <div className="flex items-start gap-2">
            <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-base font-semibold">
                Back to production
              </h2>
              <Badge>{`${done} of ${steps.length} done`}</Badge>
            </div>
            <div className="ms-auto flex shrink-0 flex-col items-end gap-1">
              {going ? (
                <Button ref={stopRef} variant="secondary" size="sm" icon={Square} onClick={onStop}>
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
          <ProgressBar
            aria-label="Steps done"
            size="sm"
            value={done}
            max={steps.length}
            className="mt-1.5"
          />
          <div className="mt-1">
            {(facts.length > 0 || suggestions.length > 0) && (
              <ul aria-label="How it was taken out" className={LIST}>
                {facts.map((fact) => {
                  const { key, tone, label, title, line } = factOf(fact);
                  return (
                    <Row
                      key={key}
                      mark={
                        <StepMark tone={tone} label={label}>
                          {tone === 'done' ? (
                            <Check className="size-3.5" strokeWidth={2.5} aria-hidden />
                          ) : (
                            <X className="size-3.5" strokeWidth={2.5} aria-hidden />
                          )}
                        </StepMark>
                      }
                      title={title}
                      line={line}
                      muted={tone === 'done'}
                    />
                  );
                })}
                {suggestions.map((key) => {
                  const s = SUGGESTIONS[key];
                  return (
                    <Row
                      key={key}
                      mark={
                        <StepMark tone="idea">
                          <Lightbulb className="size-3.5" />
                        </StepMark>
                      }
                      title={s.text}
                      muted
                      action={
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={s.icon}
                          onClick={(e) => onOpen(s.dialog, { current: e.currentTarget })}
                        >
                          {s.label}
                        </Button>
                      }
                    />
                  );
                })}
              </ul>
            )}
            <ol
              aria-label="Steps"
              className={`${LIST} ${facts.length > 0 || suggestions.length > 0 ? 'border-t border-gray-100 dark:border-white/5' : ''}`}
            >
              {steps.map((step, i) => {
                const inFlight = going && running.step === step.id;
                // The step in flight keeps its button, disabled and described by what it does.
                const disabled = inFlight || step.state === 'blocked' || step.state === 'unknown';
                const isNext = step === next && (step.state === 'todo' || step.state === 'failed');
                const state = inFlight
                  ? 'running'
                  : isNext && step.state === 'todo'
                    ? 'next'
                    : STATE_WORDS[step.state];
                return (
                  <Row
                    key={step.id}
                    mark={markOf(step, i + 1, inFlight, isNext)}
                    title={
                      <>
                        <span className="sr-only">{`Step ${i + 1}, ${state}: `}</span>
                        {TITLES[step.id]}
                      </>
                    }
                    line={
                      inFlight && step.id !== 'record' ? WHILE_RUNNING[step.id] : reasonOf(step)
                    }
                    lineId={`${reasonBase}-${step.id}`}
                    muted={step.state === 'done'}
                    danger={step.state === 'failed' && !inFlight}
                    action={
                      step.state === 'done' ? undefined : (
                        // Step 1's two buttons stack on a phone, as wide as one, so the title
                        // keeps its room.
                        <div className="flex flex-col gap-2 sm:flex-row">
                          {BUTTONS[step.id].map((button) => (
                            <Button
                              key={actionOf(button)}
                              variant="secondary"
                              size="sm"
                              icon={button.icon}
                              data-step-button={step.id}
                              data-step-action={actionOf(button)}
                              disabled={disabled}
                              aria-describedby={disabled ? `${reasonBase}-${step.id}` : undefined}
                              onClick={() => {
                                if ('dialog' in button) {
                                  onOpen(button.dialog, returnFocusFor(step.id, button.dialog));
                                } else {
                                  pending.current = step.id;
                                  stateAtClick.current = step.state;
                                  onProbe();
                                }
                              }}
                            >
                              {button.label}
                            </Button>
                          ))}
                        </div>
                      )
                    }
                  />
                );
              })}
            </ol>
          </div>
        </div>
      </Card>
    </section>
  );
}
