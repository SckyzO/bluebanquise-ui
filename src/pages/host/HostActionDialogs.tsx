import { Modal, RelativeTime } from '@sckyzo/cosmos-react';
import { useEffect, useState, type ComponentProps, type RefObject } from 'react';
import { focusIfLost } from '../../app/focus';
import { USER, useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import {
  CONFIRM_ASKS,
  NOTE_ASK,
  REASON_ASKS,
  actionToast,
  type ConfirmKey,
  type ReasonKey,
} from '../../components/actionAsks';
import { ReasonDialog } from '../../components/ReasonDialog';
import { useRunAction } from '../../components/useRunAction';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { HostDetail, Snapshot } from '../../data/model';
import { useActions, useSnapshot, useSource } from '../../data/source';
import { SUPERVISION_MAX } from '../../data/validate';
import { LogbookDialog } from './LogbookDialog';
import {
  joinNames,
  stepName,
  type Production,
  type ProductionRecord,
  type ProductionStep,
  type RunStepId,
} from './production';

/**
 * The dialogs of a host: a reason, a note, a logbook entry, a confirmation, the run of the steps
 * back to production, taking it out, or taking over someone else's claim on it.
 */
export type HostDialog =
  ReasonKey | ConfirmKey | 'note' | 'logbook' | 'run' | 'takeOut' | 'takeOver';

/** Asks for a dialog; `returnFocus` is where the focus goes back to when it closes. */
export type OpenDialog = (kind: HostDialog, returnFocus?: RefObject<HTMLElement | null>) => void;

export type DialogRequest = { kind: HostDialog; returnFocus?: RefObject<HTMLElement | null> };

const selectNow = (s: Snapshot) => s.now;

/** The steps back to production the run would send now: steps 2 to 5 not done. */
const stepsLeft = (steps: ProductionStep[]): RunStepId[] =>
  steps.flatMap((s) => (s.id === 'record' || s.state === 'done' ? [] : [s.id]));

/**
 * What the run's dialog says, of the steps left only: "Runs Probe now, End maintenance and
 * Resume, in this order. It stops at the first step that fails. The reason goes to End
 * maintenance." The reason sentence names the Supervision steps that take it.
 */
function runText(left: RunStepId[]): string {
  const runs =
    left.length === 1
      ? `Runs ${stepName(left[0]!)}.`
      : `Runs ${joinNames(left.map(stepName))}, in this order. It stops at the first step that fails.`;
  const reasoned = left.filter((id) => id === 'ack' || id === 'endMaint');
  return reasoned.length === 0
    ? runs
    : `${runs} The reason goes to ${joinNames(reasoned.map(stepName))}.`;
}

/**
 * A confirmation that closes on its own once what it asks no longer applies, and whose opener can
 * go in the same commit: the card's Run once no step is left, the claim line once the claim has
 * ended and the host has nothing left to handle. When it goes, the page's heading takes the focus
 * rather than `<body>`, as `ReasonDialog` does.
 */
function GoneOpenerConfirm(props: ComponentProps<typeof Modal.Alert>) {
  useEffect(() => focusIfLost, []);
  return <Modal.Alert {...props} />;
}

const TAKE_OUT_TEXT =
  'Drains it in Slurm (running jobs finish, no new job starts), then starts maintenance (the probe loop skips it). It stops if a step fails.';

/**
 * The page's one open dialog, whoever asked for it. It renders nothing while the role cannot act,
 * and a role that loses the right while it is open closes it: nothing is sent. The run's dialog
 * reads `steps` and step 1's `record` as they are now, and closes once no step is left; `onRun`
 * starts the page's run with the reason given, null when none was asked.
 */
export function HostActionDialogs({
  detail,
  steps,
  production,
  record,
  request,
  onClose,
  onRun,
}: {
  detail: HostDetail;
  steps: ProductionStep[];
  /** Where the host is now: the run's dialog needs 'out', the take-out's needs 'in'. */
  production: Production['state'];
  record: ProductionRecord | null;
  request: DialogRequest | null;
  onClose: () => void;
  onRun: (kind: 'back' | 'takeOut', reason: string | null) => void;
}) {
  const { canAct } = useRole();
  const act = useActions();
  const { store } = useSource();
  const runAction = useRunAction();
  const storeWrite = useStoreWrite();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const name = detail.host.name;
  const hosts = [name];
  const left = stepsLeft(steps);
  const { claim } = detail.store;
  // Take over asks about one holder, the one on the host when the dialog opened: kept with the
  // request it came with, and taken again for a new one.
  const [asked, setAsked] = useState<{ request: DialogRequest | null; holder: string | null }>({
    request: null,
    holder: null,
  });
  if (asked.request !== request) setAsked({ request, holder: claim?.by ?? null });
  const holder = asked.request === request ? asked.holder : (claim?.by ?? null);
  // Someone else did the steps, or took the host back, while the run's dialog was open; or took
  // it out (or lost its data) while the take-out's was; or the claim to take over ended, became
  // the user's or another holder's: what the dialog asks no longer applies.
  const stale =
    (request?.kind === 'run' && (left.length === 0 || production !== 'out')) ||
    (request?.kind === 'takeOut' && production !== 'in') ||
    (request?.kind === 'takeOver' && (claim === null || claim.by === USER || claim.by !== holder));

  useEffect(() => {
    if ((!canAct || stale) && request !== null) onClose();
  }, [canAct, stale, request, onClose]);

  if (!canAct || request === null || stale) return null;
  const { kind, returnFocus } = request;

  if (kind === 'run') {
    const title = `Back to production: ${name}`;
    const text = runText(left);
    const confirm = `Run ${left.length} ${left.length === 1 ? 'step' : 'steps'}`;
    // Acknowledge error and End maintenance take a reason: the dialog asks it, from step 1's record.
    if (left.includes('ack') || left.includes('endMaint')) {
      return (
        <ReasonDialog
          title={title}
          text={text}
          max={SUPERVISION_MAX}
          confirmLabel={confirm}
          initialValue={record?.text}
          hint={
            record === null ? undefined : (
              <>
                {`From ${record.by}'s ${record.kind === 'note' ? 'note' : 'logbook entry'}, `}
                <RelativeTime value={record.at} now={now} />
              </>
            )
          }
          returnFocus={returnFocus}
          onClose={onClose}
          onConfirm={(reason) => {
            onClose();
            onRun('back', reason);
          }}
        />
      );
    }
    return (
      // Aligned to the start, as the run's reason dialog is: one action, one look.
      <GoneOpenerConfirm
        open
        intent="info"
        layout="horizontal"
        title={title}
        message={text}
        cancelLabel="Cancel"
        labels={{ confirm }}
        onClose={onClose}
        onConfirm={() => {
          onClose();
          onRun('back', null);
        }}
      />
    );
  }
  if (kind === 'takeOut') {
    // The reason goes to the drain too: the drain's limit holds.
    const drain = REASON_ASKS.drain;
    return (
      <ReasonDialog
        title={`Take ${name} out of production`}
        text={TAKE_OUT_TEXT}
        max={drain.max}
        noLeadingDash={drain.noLeadingDash}
        intent="danger"
        confirmLabel="Take out"
        returnFocus={returnFocus}
        onClose={onClose}
        onConfirm={(reason) => {
          onClose();
          onRun('takeOut', reason);
        }}
      />
    );
  }

  if (kind === 'takeOver') {
    // Not stale: the holder asked about still holds the claim, and it is not the user.
    const { by, since } = claim!;
    return (
      <GoneOpenerConfirm
        open
        intent="warning"
        layout="horizontal"
        title={`Take over ${name}`}
        message={`${by} is on ${name} since ${formatWhen(since, now, timeZone)}. Take over?`}
        cancelLabel="Cancel"
        labels={{ confirm: 'Take over' }}
        onClose={onClose}
        onConfirm={() => {
          onClose();
          storeWrite(`You are on ${name}`, () => store.claim(name, USER));
        }}
      />
    );
  }

  if (kind === 'note') {
    return (
      <ReasonDialog
        title={NOTE_ASK.title(name)}
        text={NOTE_ASK.text}
        label={NOTE_ASK.field}
        noun={NOTE_ASK.noun}
        max={NOTE_ASK.max}
        confirmLabel={NOTE_ASK.confirm}
        returnFocus={returnFocus}
        onClose={onClose}
        onConfirm={(text) => {
          onClose();
          storeWrite(`Note added to ${name}`, () => store.addNote([name], text, USER));
        }}
      />
    );
  }
  if (kind === 'logbook') {
    return <LogbookDialog host={name} returnFocus={returnFocus} onClose={onClose} />;
  }
  if (kind === 'powerOff' || kind === 'powerReset') {
    const ask = CONFIRM_ASKS[kind];
    // Cosmos's Modal.Alert has no `returnFocus`: the focus goes back through its own chain.
    return (
      <Modal.Alert
        open
        intent="danger"
        title={ask.title(hosts)}
        message={ask.text(hosts)}
        cancelLabel="Cancel"
        labels={{ confirm: ask.confirm }}
        onClose={onClose}
        onConfirm={() => {
          onClose();
          runAction(actionToast(ask.name, hosts), () => ask.send(act, hosts));
        }}
      />
    );
  }
  const ask = REASON_ASKS[kind];
  return (
    <ReasonDialog
      title={ask.title(hosts)}
      text={ask.text}
      label={ask.field}
      max={ask.max}
      noLeadingDash={ask.noLeadingDash}
      intent={ask.danger ? 'danger' : undefined}
      confirmLabel={ask.confirm}
      returnFocus={returnFocus}
      onClose={onClose}
      onConfirm={(reason) => {
        onClose();
        runAction(actionToast(ask.name, hosts), () => ask.send(act, hosts, reason));
      }}
    />
  );
}
