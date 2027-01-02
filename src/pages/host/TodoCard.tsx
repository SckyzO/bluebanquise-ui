// The to-do card on the Overview: the steps done folded in one line, then the
// steps left, each with its number, its reason and its button, and the run of the steps left. The
// buttons are for who can act: the rest reads the same list without them.
import {
  Badge,
  Button,
  Checklist,
  RelativeTime,
  SectionCard,
  StepMark,
  type Intent,
} from '@sckyzo/cosmos-react';
import { ListChecks, Lock, type LucideIcon } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusHeading, focusIfLost, focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { menuLabel } from '../../components/actionAsks';
import { checkShort, notCheckedText } from '../../data/checks';
import {
  type HostInput,
  type ProductionStep,
  slurmReasonParts,
  staleText,
  type StepId,
} from '../../data/production';
import { selectNow, useSnapshot } from '../../data/source';
import type { HostDialog } from './HostActionDialogs';
import { nextStep, runBlockedReason, stepsDone } from './production';
import { StepProgress } from './StepProgress';
import { STEP_TITLES } from './stepWords';
import { RunLine } from './RunLine';
import type { RunView } from './useStepRun';

// What step 1 says while it is to do: what counts as the record.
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
  drain: [{ label: menuLabel('drain'), icon: ACTION_ICONS.drain, dialog: 'drain' }],
  record: [
    { label: menuLabel('note'), icon: ACTION_ICONS.note, dialog: 'note' },
    { label: 'Logbook entry…', icon: ACTION_ICONS.logbook, dialog: 'logbook' },
  ],
  probe: [{ label: menuLabel('probe'), icon: ACTION_ICONS.probe, probe: true }],
  ack: [{ label: menuLabel('ack'), icon: ACTION_ICONS.ack, dialog: 'ack' }],
  endMaint: [{ label: menuLabel('maintStop'), icon: ACTION_ICONS.maintStop, dialog: 'maintStop' }],
  resume: [{ label: menuLabel('resume'), icon: ACTION_ICONS.resume, dialog: 'resume' }],
};

// What a step's button does, to tell step 1's two apart.
const actionOf = (button: StepButton): string => ('dialog' in button ? button.dialog : 'probe');

const notCheckedLine = ({ notChecked }: ProductionStep): string | null =>
  notChecked === undefined ? null : notCheckedText(notChecked.probes.map((p) => p.id));

// What a screen reader hears of a step's state, in its title: the mark only draws it.
const STATE_WORDS: Record<ProductionStep['state'], string> = {
  done: 'done',
  todo: 'to do',
  blocked: 'blocked',
  unknown: 'unknown',
  failed: 'failed',
};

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

/**
 * The card, shown while the host is out of production. `intent` is its accent. `onOpen` asks the page for a dialog with
 * the clicked button as the place the focus goes back to; `onProbe` sends Probe now, which asks
 * nothing. `view` is the run the page holds. Its line, the page's one live region for the run
 * while the card shows, takes the place of the blocked reason under Run; while a run goes, Run
 * turns into the line's Stop, and a Back to production run shows the step in flight's spinner.
 * Run is beside the title, and under the steps in a card with no room for both (`isNarrow`).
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
  isNarrow,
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
  isNarrow: boolean;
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
  const inSlurm = host.slurm !== null && (
    <>
      <NodeStateBadge layer="slurm" state={host.slurm} /> in Slurm
    </>
  );
  const factOf = (step: ProductionStep): ReactNode => {
    switch (step.id) {
      case 'drain': {
        if (host.slurm === 'resuming') return inSlurm;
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
            Written {ago(step.record.at)} by {step.record.by}
            {step.record.removed === null
              ? `: ${step.record.text}`
              : `, text removed by ${step.record.removed.by}`}
          </>
        );
      case 'probe':
        return lastProbe === null ? (
          (notCheckedLine(step) ?? 'Every check passed')
        ) : (
          <>
            Last pass {ago(lastProbe)}: {notCheckedLine(step) ?? 'every check passed'}
          </>
        );
      case 'ack':
        return 'No latched error';
      case 'endMaint':
        return 'Not in maintenance';
      case 'resume':
        return inSlurm;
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
        return step.stale === undefined ? null : staleText(input.detail, step.stale, when);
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
        return step.hint ?? (step.id === 'record' ? RECORD_LINE : notCheckedLine(step));
      case 'done':
        return null;
    }
  };

  // The maintenance is optional while the host is not in it: End maintenance reads done, which also
  // takes a Supervision that is there to start one.
  const maintOptional = canAct && steps.some((s) => s.id === 'endMaint' && s.state === 'done');

  const run = canAct ? (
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
          icon={ACTION_ICONS.runSteps}
          data-run
          disabled={blocked !== null}
          aria-describedby={blocked === null || view?.going === true ? undefined : reasonId}
          onClick={onRun}
        >
          Run the remaining steps…
        </Button>
      )}
      <RunLine view={view} onStop={onStop} afterStop={afterStop} />
    </div>
  ) : undefined;

  return (
    <div ref={sectionRef}>
      <SectionCard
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
        action={isNarrow ? undefined : run}
      >
        <Checklist
          steps={steps.map((step, i) => {
            const inFlight = going && view?.step === step.id;
            // The step in flight keeps its button, disabled and described by what it does. A record
            // can be written while the store has not said whether there is one.
            const disabled =
              inFlight ||
              step.state === 'blocked' ||
              (step.state === 'unknown' && step.id !== 'record');
            const isNext = step === next;
            const urgent = step.id === 'drain' && step.state === 'todo';
            const line = inFlight && step.id !== 'record' ? WHILE_RUNNING[step.id] : reasonOf(step);
            const lineId = `${reasonBase}-${step.id}`;
            return {
              id: step.id,
              title: STEP_TITLES[step.id],
              status:
                step.state === 'done'
                  ? 'done'
                  : inFlight
                    ? 'running'
                    : step.state === 'failed'
                      ? 'failed'
                      : isNext
                        ? 'active'
                        : 'pending',
              statusLabel: inFlight
                ? 'running'
                : isNext && step.state === 'todo'
                  ? 'next'
                  : STATE_WORDS[step.state],
              // Drain still to do is as red as a failure, and its line is not.
              mark: urgent && !inFlight ? <StepMark status="failed">{i + 1}</StepMark> : undefined,
              description: line === null ? undefined : <span id={lineId}>{line}</span>,
              fact: step.state === 'done' ? factOf(step) : undefined,
              action: canAct ? (
                // Step 1's two buttons sit side by side and wrap.
                <div className="flex flex-wrap gap-2">
                  {BUTTONS[step.id].map((button, at, all) => (
                    <Button
                      key={actionOf(button)}
                      // One filled button a step, the last, as in a foot.
                      variant={isNext && at === all.length - 1 ? 'primary' : 'secondary'}
                      intent={urgent ? 'danger' : undefined}
                      size="sm"
                      icon={button.icon}
                      data-step-button={step.id}
                      data-step-action={actionOf(button)}
                      ref={loss.ref(step.id)}
                      disabled={disabled}
                      aria-describedby={disabled ? lineId : undefined}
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
              ) : undefined,
            };
          })}
          doneAction={
            maintOptional && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-(--color-text-secondary)">optional</span>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={ACTION_ICONS.maintStart}
                  data-start-maint=""
                  ref={loss.ref('endMaint')}
                  onClick={() => onOpen('maintStart', startMaintFocus())}
                >
                  {menuLabel('maintStart')}
                </Button>
              </div>
            )
          }
        />
        {isNarrow && run !== undefined && (
          <div className="mt-2 border-t border-gray-100 pt-3 dark:border-white/5">{run}</div>
        )}
      </SectionCard>
    </div>
  );
}
