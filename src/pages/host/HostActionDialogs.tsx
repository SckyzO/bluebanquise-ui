import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, type RefObject } from 'react';
import { USER, useRole } from '../../app/role';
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
import type { HostDetail } from '../../data/model';
import { useActions, useSource } from '../../data/source';

/** The dialogs of a host: a reason, a note, or a confirmation. */
export type HostDialog = ReasonKey | ConfirmKey | 'note';

/** Asks for a dialog; `returnFocus` is where the focus goes back to when it closes. */
export type OpenDialog = (kind: HostDialog, returnFocus?: RefObject<HTMLElement | null>) => void;

export type DialogRequest = { kind: HostDialog; returnFocus?: RefObject<HTMLElement | null> };

/**
 * The page's one open dialog, whoever asked for it. It renders nothing while the role cannot act,
 * and a role that loses the right while it is open closes it: nothing is sent.
 */
export function HostActionDialogs({
  detail,
  request,
  onClose,
}: {
  detail: HostDetail;
  request: DialogRequest | null;
  onClose: () => void;
}) {
  const { canAct } = useRole();
  const act = useActions();
  const { store } = useSource();
  const runAction = useRunAction();
  const storeWrite = useStoreWrite();
  const name = detail.host.name;
  const hosts = [name];

  useEffect(() => {
    if (!canAct && request !== null) onClose();
  }, [canAct, request, onClose]);

  if (!canAct || request === null) return null;
  const { kind, returnFocus } = request;

  if (kind === 'note') {
    return (
      <ReasonDialog
        title={NOTE_ASK.title(name)}
        text={NOTE_ASK.text}
        label={NOTE_ASK.field}
        max={NOTE_ASK.max}
        confirmLabel={NOTE_ASK.confirm}
        returnFocus={returnFocus}
        onClose={onClose}
        onConfirm={(text) => {
          onClose();
          storeWrite(`Note added to ${name}`, () => store.addNote(name, text, USER));
        }}
      />
    );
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
