// The to-do card on the Overview (spec section 4): the steps done folded in one line, then the
// steps left, each with its number, its reason and its button, and the run of the steps left. The
// buttons are for who can act: the rest reads the same list without them.
import {
  Badge,
  Button,
  RelativeTime,
  SectionCard,
  Spinner,
  type Intent,
} from '@sckyzo/cosmos-react';
import {
  Check,
  CirclePause,
  CirclePlay,
  ListChecks,
  Lock,
  MessageSquare,
  NotebookPen,
  RefreshCw,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { focusHeading, focusIfLost, focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { StepMark, type StepMarkTone } from '../../components/StepMark';
import { menuLabel } from '../../components/actionAsks';
import { checkShort } from '../../data/checks';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import type { HostDialog } from './HostActionDialogs';
import {
  nextStep,
  noFreshData,
  runBlockedReason,
  slurmReasonParts,
  stepsDone,
  type HostInput,
  type ProductionStep,
  type StepId,
} from './production';
import { StepProgress } from './StepProgress';
import { STEP_TITLES } from './stepWords';
import { RunLine } from './RunLine';
import type { RunView } from './useStepRun';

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

const selectNow = (s: Snapshot) => s.now;

/**
 * Notes which step's button held the focus as it left the page. `ref(id)` is the ref of a step's
 * buttons, the same function at every render so that React does not detach and attach it again;
 * `take` says the step, once.
 */
class FocusLoss {
  private from: StepId | null = null;
  private readonly refs = new Map<StepId, (el: HTMLElement | null) => (() => void) | void>();

  ref(id: StepId) {
    let ref = this.refs.get(id);
    if (ref === undefined) {
      ref = (el) => {
        if (el === null) return;
        return () => {
          if (document.activeElement === el) this.from = id;
        };
      };
      this.refs.set(id, ref);
    }
    return ref;
  }

  take(): StepId | null {
    const id = this.from;
    this.from = null;
    return id;
  }
}

/** The color of the line under a failed step. */
export const DANGER_LINE_TONE = 'text-red-700 dark:text-red-400';

// A row of the card: a mark, the words and, for who can act, a column for the button. Each class
// stands whole, between spaces or quotes: Tailwind reads them from this file.
const rowGrid = (buttons: boolean) =>
  [
    'py-row-8 grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5',
    '@min-[40rem]/todo:items-center',
    buttons ? '@min-[40rem]/todo:grid-cols-[1.5rem_minmax(0,1fr)_auto]' : '',
  ].join(' ');

/**
 * One row of the card, a step left to do: its mark, its title and a line under it, and
 * its button. The mockup's checklist row, denser than a `StackedList` item (docs/cosmos-ports.md).
 * The space between the title and the line keeps the text whole for a copy and a search.
 */
function Row({
  mark,
  title,
  line,
  lineId,
  danger = false,
  action,
}: {
  mark: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  lineId?: string;
  /** A failed step: its line is red. */
  danger?: boolean;
  action?: ReactNode;
}) {
  return (
    <li className={rowGrid(action !== undefined)}>
      {mark}
      <div className="min-w-0 @min-[64rem]/todo:flex @min-[64rem]/todo:flex-wrap @min-[64rem]/todo:items-baseline @min-[64rem]/todo:gap-x-2">
        <span className="block text-sm">{title}</span>
        {line !== null && line !== undefined && (
          <>
            {' '}
            <span
              id={lineId}
              className={`mt-0.5 block text-xs @min-[64rem]/todo:mt-0 ${danger ? DANGER_LINE_TONE : 'text-(--color-text-secondary)'}`}
            >
              {line}
            </span>
          </>
        )}
      </div>
      {action !== undefined && (
        <div className="col-start-2 mt-2 @min-[40rem]/todo:col-start-3 @min-[40rem]/todo:row-start-1 @min-[40rem]/todo:mt-0">
          {action}
        </div>
      )}
    </li>
  );
}

// The lists of the card: a divider between rows, the color of a `StackedList`'s.
const LIST = 'divide-y divide-gray-100 dark:divide-white/5';

/**
 * The card, shown while the host is out of production. `intent` is its accent. `onOpen` asks the page for a dialog with
 * the clicked button as the place the focus goes back to; `onProbe` sends Probe now, which asks
 * nothing. `view` is the run the page holds. Its line, the page's one live region for the run
 * while the card shows, takes the place of the blocked reason under Run; while a run goes, Run
 * turns into the line's Stop, and a Back to production run shows the step in flight's spinner.
 */
export function TodoCard({
  input,
  steps,
  view,
  intent,
  onOpen,
  onProbe,
  onRun,
  onStop,
  headingRef,
}: {
  input: HostInput;
  steps: ProductionStep[];
  view: RunView | null;
  intent: Intent;
  onOpen: (kind: HostDialog, returnFocus: RefObject<HTMLElement | null>) => void;
  onProbe: () => void;
  onRun: () => void;
  onStop: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const reasonId = useId();
  const reasonBase = useId();
  const now = useSnapshot(selectNow);
  const { canAct } = useRole();
  const timeZone = useTimeZone();
  const when = (t: number) => formatWhen(t, now, timeZone);
  const ago = (t: number) => <RelativeTime value={t} now={now} />;
  const { host, supervision } = input.detail;
  const lastProbe = supervision?.lastProbe ?? null;
  const done = stepsDone(steps);
  const going = view?.going === true && view.kind === 'back';
  const blocked = runBlockedReason(steps, view?.going === true && view.kind === 'takeOut');
  const next = nextStep(steps);
  const section = useRef<HTMLElement | null>(null);
  // The step whose button held the focus as it left the page, until the effect below has moved it.
  const [loss] = useState(() => new FocusLoss());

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
  // The optional Start maintenance… goes once the maintenance has started: its dialog gives the
  // focus back to it while it is there, else to what comes after End maintenance.
  const startMaintFocus = (): RefObject<HTMLElement | null> => ({
    get current() {
      return (
        section.current?.querySelector<HTMLElement>('[data-start-maint]') ?? focusAfter('endMaint')
      );
    },
    set current(_) {},
  });
  const returnFocusFor = (id: StepId, action: string): RefObject<HTMLElement | null> => ({
    get current() {
      return stepButton(id, action) ?? focusAfter(id);
    },
    set current(_) {},
  });

  // A step's button that holds the focus as it goes, because its row folds or the optional button
  // is no longer offered, would drop the focus to the page: it moves on as the rule above says.
  // The ref's cleanup runs as the button leaves, while it still has the focus. A dialog's result
  // closed before the pack shows the change gives the focus back to a button that goes a moment
  // later; Probe now, which has no dialog, goes the same way.
  useEffect(() => {
    const id = loss.take();
    if (id === null) return;
    if (focusIsLost()) focusAfter(id)?.focus();
  });

  // The run's Stop, when the run ends with the focus on it, hands the focus to Run, else to the
  // card's heading.
  const afterStop = () => {
    const run = section.current?.querySelector<HTMLElement>('[data-run]:not(:disabled)');
    if (run) run.focus();
    else focusHeading(section.current?.querySelector<HTMLElement>('h2'));
  };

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

  // What made a step done, for the folded line: the step's done sub-line.
  const factOf = (step: ProductionStep): ReactNode => {
    switch (step.id) {
      case 'drain': {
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
      case 'record':
        return step.record === undefined ? null : (
          <>
            Written {ago(step.record.at)} by {step.record.by}: {step.record.text}
          </>
        );
      case 'probe':
        return lastProbe === null ? (
          'Every check passed'
        ) : (
          <>Last pass {ago(lastProbe)}: every check passed</>
        );
      case 'ack':
        return 'No latched error';
      case 'endMaint':
        return 'Not in maintenance';
      case 'resume':
        return host.slurm === null ? null : (
          <>
            <NodeStateBadge layer="slurm" state={host.slurm} /> in Slurm
          </>
        );
    }
  };

  // What a step left to do says under its title.
  const reasonOf = (step: ProductionStep): ReactNode => {
    switch (step.state) {
      case 'blocked':
        return step.blockedBy === undefined ? null : (
          <>
            <Lock aria-hidden="true" className="me-1 inline size-3 align-[-1px]" />
            {step.blockedBy}
          </>
        );
      case 'unknown':
        return step.stale === undefined
          ? null
          : noFreshData(step.stale.pack, step.stale.since, when);
      case 'failed': {
        const failing = step.failing ?? [];
        const checks = failing.map((p, i) => (
          <span key={p.id}>
            {i > 0 && ', '}
            {p.label} (<span className="font-mono">{checkShort(p.id)}</span>)
          </span>
        ));
        return (
          <>
            {checks} still {failing.length === 1 ? 'fails' : 'fail'}
            {lastProbe !== null && <>, {ago(lastProbe)}</>}
          </>
        );
      }
      case 'todo':
        if (step.id === 'drain') {
          return supervision?.probes.some((p) => p.ok === false && p.id === 'check_bmc')
            ? 'Still takes jobs: drain it before you touch the BMC'
            : 'Still takes jobs: drain it before the repair';
        }
        return step.hint ?? (step.id === 'record' ? RECORD_LINE : null);
      case 'done':
        return null;
    }
  };

  // The mark of a step: a spinner while the run has it, else its number, filled with the accent for
  // the next one and red when its last try failed, or when Drain is still to do.
  const markOf = (step: ProductionStep, n: number, inFlight: boolean, isNext: boolean) => {
    if (inFlight)
      return (
        <StepMark tone="todo">
          <Spinner size="xs" decorative />
        </StepMark>
      );
    const danger = step.state === 'failed' || (step.id === 'drain' && step.state === 'todo');
    const tone: StepMarkTone = danger ? 'failed' : isNext ? 'next' : 'todo';
    return <StepMark tone={tone}>{n}</StepMark>;
  };

  const doneSteps = steps.filter((s) => s.state === 'done');
  // The maintenance is optional while the host is not in it: End maintenance reads done, which also
  // takes a Supervision that is there to start one.
  const maintOptional = canAct && steps.some((s) => s.id === 'endMaint' && s.state === 'done');

  return (
    <div ref={sectionRef} className="@container/todo h-full">
      <SectionCard
        className="h-full"
        id="back-to-production"
        as="h2"
        title="Back to production"
        titleRef={headingRef}
        icon={ListChecks}
        accent={intent}
        badge={
          <span className="inline-flex items-center gap-2">
            <Badge>{`${done} of ${steps.length} done`}</Badge>
            <StepProgress done={done} total={steps.length} />
          </span>
        }
        action={
          canAct ? (
            <div className="flex flex-wrap-reverse items-center justify-end gap-x-3 gap-y-1">
              {blocked !== null && view?.going !== true && (
                <p id={reasonId} className="text-xs text-(--color-text-secondary)">
                  {blocked}
                </p>
              )}
              {!going && (
                <Button
                  variant="soft"
                  size="sm"
                  data-run
                  disabled={blocked !== null}
                  aria-describedby={blocked === null || view?.going === true ? undefined : reasonId}
                  onClick={onRun}
                >
                  Run the remaining steps
                </Button>
              )}
              <RunLine view={view} onStop={onStop} afterStop={afterStop} />
            </div>
          ) : undefined
        }
      >
        {doneSteps.length > 0 && (
          <div
            className={`${rowGrid(canAct)} ${doneSteps.length < steps.length ? 'border-b border-gray-100 dark:border-white/5' : ''}`}
          >
            <StepMark tone="done">
              <Check className="size-3.5" strokeWidth={2.5} />
            </StepMark>
            <p className="min-w-0 text-sm wrap-anywhere text-(--color-text-secondary)">
              <span className="sr-only">Done: </span>
              {doneSteps
                .map((step) => ({ id: step.id, fact: factOf(step) }))
                .filter(({ fact }) => fact !== null)
                .map(({ id, fact }, i) => (
                  <Fragment key={id}>
                    {i > 0 && ' · '}
                    {fact}
                  </Fragment>
                ))}
            </p>
            {maintOptional && (
              <div className="col-start-2 mt-1 flex items-center gap-1.5 @min-[40rem]/todo:col-start-3 @min-[40rem]/todo:row-start-1 @min-[40rem]/todo:mt-0">
                <span className="text-xs text-(--color-text-secondary)">optional</span>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Wrench}
                  data-start-maint=""
                  ref={loss.ref('endMaint')}
                  onClick={() => onOpen('maintStart', startMaintFocus())}
                >
                  {menuLabel('maintStart')}
                </Button>
              </div>
            )}
          </div>
        )}
        {doneSteps.length < steps.length && (
          <ol aria-label="Steps" className={LIST}>
            {steps.map((step, i) => {
              if (step.state === 'done') return null;
              const inFlight = going && view?.step === step.id;
              // The step in flight keeps its button, disabled and described by what it does.
              const disabled = inFlight || step.state === 'blocked' || step.state === 'unknown';
              const isNext = step === next;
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
                      {STEP_TITLES[step.id]}
                    </>
                  }
                  line={inFlight && step.id !== 'record' ? WHILE_RUNNING[step.id] : reasonOf(step)}
                  lineId={`${reasonBase}-${step.id}`}
                  danger={step.state === 'failed' && !inFlight}
                  action={
                    // Step 1's two buttons sit side by side and wrap.
                    canAct ? (
                      <div className="flex flex-wrap gap-2">
                        {BUTTONS[step.id].map((button) => (
                          <Button
                            key={actionOf(button)}
                            variant={isNext ? 'primary' : 'secondary'}
                            intent={
                              step.id === 'drain' && step.state === 'todo' ? 'danger' : undefined
                            }
                            size="sm"
                            icon={button.icon}
                            data-step-button={step.id}
                            data-step-action={actionOf(button)}
                            ref={loss.ref(step.id)}
                            disabled={disabled}
                            aria-describedby={disabled ? `${reasonBase}-${step.id}` : undefined}
                            onClick={() => {
                              if ('dialog' in button) {
                                onOpen(button.dialog, returnFocusFor(step.id, button.dialog));
                              } else {
                                onProbe();
                              }
                            }}
                          >
                            {button.label}
                          </Button>
                        ))}
                      </div>
                    ) : undefined
                  }
                />
              );
            })}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}
