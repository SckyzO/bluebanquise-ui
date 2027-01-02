import { Modal, RelativeTime } from '@sckyzo/cosmos-react';
import { useEffect, useState, type ComponentProps, type RefObject } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusIfLost } from '../../app/focus';
import { allows, useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { needOf } from '../../components/actions/guards';
import {
  NodeActionDialogs,
  type NodeActionRequest,
} from '../../components/actions/NodeActionDialogs';
import { ReasonDialog } from '../../components/ReasonDialog';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { HostDetail } from '../../data/model';
import { selectNow, useSnapshot, useSource, type Need } from '../../data/source';
import { joinNames } from '../../data/joinNames';
import type { Production, ProductionRecord, ProductionStep } from '../../data/production';
import { STORE_TEXT_MAX, SUPERVISION_MAX, drainReasonMax, onOneLine } from '../../data/validate';
import { assignedText } from '../operations/claim';
import { LogbookDialog } from './LogbookDialog';
import { stepName, type RunStepId } from './production';

/** The page's own dialogs: the run back to production, a logbook entry, taking over a claim. */
type PageDialog = 'logbook' | 'run' | 'takeOver';

/**
 * What a button of the page opens: one of its own dialogs, or the dialog of an action on the host,
 * by its key, as the Actions menu would open it.
 */
export type HostDialog =
  PageDialog | 'ack' | 'maintStart' | 'maintStop' | 'drain' | 'resume' | 'note';

/** Asks for a dialog; `returnFocus` is where the focus goes back to when it closes. */
export type OpenDialog = (kind: HostDialog, returnFocus?: RefObject<HTMLElement | null>) => void;

/** Opens the logbook dialog with `text` as What was done; `onAdded` runs once the store has the entry. */
export type OpenLogbook = (
  text: string,
  onAdded: () => void,
  returnFocus?: RefObject<HTMLElement | null>
) => void;

/**
 * The page's one open dialog: one of its own, or a menu item's on the host, which the shared
 * dialogs serve. Hold it in state: `NodeActionDialogs` opens a new dialog for a new request.
 */
export type DialogRequest =
  | { kind: Exclude<PageDialog, 'logbook'>; returnFocus?: RefObject<HTMLElement | null> }
  | {
      kind: 'logbook';
      returnFocus?: RefObject<HTMLElement | null>;
      text?: string;
      onAdded?: () => void;
    }
  | ({ kind: 'item' } & NodeActionRequest);

/** What the source must do for what a dialog sends; null for a write to BBUI's store. */
function needOfRequest(request: DialogRequest): Need | null {
  if (request.kind === 'item') return needOf(request.item.key);
  return request.kind === 'run' ? 'actions' : null;
}

/** The steps back to production the run would send now: those not done. */
const stepsLeft = (steps: ProductionStep[]): RunStepId[] =>
  steps.flatMap((s) => (s.id === 'record' || s.state === 'done' ? [] : [s.id]));

/**
 * What the run's dialog says, of the steps left only: "Runs Probe now, End maintenance and
 * Resume, in this order. It stops at the first step that fails. The reason goes to End maintenance
 * and Resume." Every step but Probe now takes the reason: Supervision keeps it, and
 * the journal keeps Resume's.
 */
function runText(left: RunStepId[]): string {
  const runs =
    left.length === 1
      ? `Runs ${stepName(left[0]!)}.`
      : `Runs ${joinNames(left.map(stepName))}, in this order. It stops at the first step that fails.`;
  const reasoned = left.filter((id) => id !== 'probe');
  return reasoned.length === 0
    ? runs
    : `${runs} The reason goes to ${joinNames(reasoned.map(stepName))}.`;
}

/** The run's reason goes to Supervision and to the journal: the shorter limit holds. */
const RUN_REASON_MAX = Math.min(SUPERVISION_MAX, STORE_TEXT_MAX);

/**
 * A confirmation that closes on its own once what it asks no longer applies, and whose opener can
 * go in the same commit: the claim line, once the claim has ended and the host has nothing left to
 * handle. When it goes, the page's heading takes the focus rather than `<body>`, as `ReasonDialog`
 * does.
 */
function GoneOpenerConfirm(props: ComponentProps<typeof Modal.Alert>) {
  useEffect(() => focusIfLost, []);
  return <Modal.Alert {...props} />;
}

/**
 * The page's one open dialog, whoever asked for it. The actions on the host go through the shared
 * dialogs, `NodeActionDialogs`, prefilled with `prefill`; the Confirm of Take out of production
 * starts the page's take-out run. It renders nothing while the role or the source cannot do what it
 * sends, and a role that loses the right while it is open closes it: nothing is sent. The run's
 * dialog always asks a reason, from the record step, reads `steps` and `record` as they are now,
 * and closes once no step is left; `onRun` starts the page's run with the reason given.
 */
export function HostActionDialogs({
  detail,
  steps,
  production,
  record,
  request,
  prefill,
  onClose,
  onRun,
}: {
  detail: HostDetail;
  steps: ProductionStep[];
  /** Where the host is now: the run's dialog needs 'out', the take-out's needs 'in'. */
  production: Production['state'];
  record: ProductionRecord | null;
  request: DialogRequest | null;
  /** The reason an action's dialog opens with: the title of the first attention row. */
  prefill: string;
  onClose: () => void;
  onRun: (kind: 'back' | 'takeOut', reason: string) => void;
}) {
  const role = useRole();
  const { user } = role;
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const name = detail.host.name;
  const left = stepsLeft(steps);
  const claim = detail.store.claim;
  // Reassign… asks about one holder, the one on the host when the dialog opened: kept with the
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
    (request?.kind === 'item' && request.item.key === 'takeOut' && production !== 'in') ||
    (request?.kind === 'takeOver' && (claim === null || claim.by === user || claim.by !== holder));

  const refused = request !== null && !allows(role, needOfRequest(request));

  useEffect(() => {
    if ((refused || stale) && request !== null) onClose();
  }, [refused, stale, request, onClose]);

  if (refused || request === null || stale) return null;

  if (request.kind === 'item') {
    return (
      <NodeActionDialogs
        request={request}
        context={null}
        prefill={prefill}
        onClose={onClose}
        // Taking the host out is the page's run, Drain then Start maintenance: Confirm starts it.
        onConfirm={
          request.item.key === 'takeOut'
            ? (reason) => {
                onClose();
                onRun('takeOut', reason);
              }
            : undefined
        }
      />
    );
  }

  const { returnFocus } = request;
  if (request.kind === 'logbook') {
    return (
      <LogbookDialog
        host={name}
        returnFocus={returnFocus}
        initialText={request.text}
        onAdded={request.onAdded}
        onClose={onClose}
      />
    );
  }

  if (request.kind === 'run') {
    // The strictest rule of the steps the run sends: Drain's, when Drain is one of them.
    const drains = left.includes('drain');
    // A record whose text was removed proposes nothing.
    const quoted = record?.removed === null ? record : null;
    return (
      <ReasonDialog
        title={`Back to production: ${name}`}
        text={runText(left)}
        max={drains ? Math.min(RUN_REASON_MAX, drainReasonMax(user)) : RUN_REASON_MAX}
        noLeadingDash={drains}
        confirmIcon={ACTION_ICONS.runSteps}
        confirmLabel={`Run ${left.length} ${left.length === 1 ? 'step' : 'steps'}`}
        // A reason is one line, where a note may have several.
        initialValue={quoted === null ? undefined : onOneLine(quoted.text)}
        hint={
          quoted === null ? undefined : (
            <>
              {`From ${quoted.by}'s ${quoted.kind === 'note' ? 'note' : 'logbook entry'}, `}
              <RelativeTime value={quoted.at} now={now} />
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

  // Takeover is the last kind. Not stale: the holder asked about still holds the claim, and it is not the user.
  const { by, since } = claim!;
  return (
    <GoneOpenerConfirm
      open
      intent="warning"
      layout="horizontal"
      title={`Reassign ${name} to you?`}
      message={`${name} has been assigned to ${by} since ${formatWhen(since, now, timeZone)}. Reassign it to you?`}
      cancelLabel="Cancel"
      labels={{ confirm: 'Reassign' }}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        void storeWrite(assignedText([name]), () => store.claim([name], user, true));
      }}
    />
  );
}
