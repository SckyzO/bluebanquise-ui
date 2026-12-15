import { Badge, Button, Modal } from '@sckyzo/cosmos-react';
import {
  Check,
  CirclePause,
  CirclePlay,
  Layers,
  MessageSquare,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { PowerMenu } from '../../components/PowerMenu';
import { ReasonDialog } from '../../components/ReasonDialog';
import { useRunAction } from '../../components/useRunAction';
import { useStoreWrite } from '../../components/useStoreWrite';
import { USER, useRole } from '../../app/role';
import {
  CONFIRM_ASKS,
  DIRECT_ASKS,
  NOTE_ASK,
  REASON_ASKS,
  actionToast,
  menuLabel,
  type ConfirmKey,
  type DirectKey,
  type ReasonKey,
} from '../../components/actionAsks';
import type { HostDetail, PowerAction } from '../../data/model';
import { useActions, useSource } from '../../data/source';

// The PowerMenu picks a PowerAction; each is one ask of the shared modules.
const POWER_KEYS: Record<PowerAction, DirectKey | ConfirmKey> = {
  on: 'powerOn',
  off: 'powerOff',
  reset: 'powerReset',
  pxe: 'bootPxe',
  disk: 'bootDisk',
  bios: 'bootBios',
};

type Dialog = { kind: ReasonKey } | { kind: ConfirmKey } | { kind: 'note' };

/** The actions an operator can run on a host, and the dialogs that ask before they do. */
export function HostActions({ detail }: { detail: HostDetail }) {
  const { host, supervision } = detail;
  const { canAct, role } = useRole();
  const act = useActions();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { store } = useSource();
  const runAction = useRunAction();
  const storeWrite = useStoreWrite();

  // Every action goes through here and closes its dialog first.
  const run = (title: string, send: () => string) => {
    setDialog(null);
    runAction(title, send);
  };
  const hosts = [host.name];
  const runDirect = (key: DirectKey) =>
    run(actionToast(DIRECT_ASKS[key].name, hosts), () => DIRECT_ASKS[key].send(act, hosts));

  const reasonAsk =
    dialog !== null && dialog.kind in REASON_ASKS ? REASON_ASKS[dialog.kind as ReasonKey] : null;
  const confirmAsk =
    dialog !== null && dialog.kind in CONFIRM_ASKS ? CONFIRM_ASKS[dialog.kind as ConfirmKey] : null;
  const inMaintenance = supervision.maintenance !== null;
  const outOfProduction = host.slurm === 'drain' || host.slurm === 'down';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={RefreshCw} onClick={() => runDirect('probe')}>
          {menuLabel('probe')}
        </Button>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            icon={Check}
            disabled={!host.latched}
            aria-describedby={host.latched ? undefined : 'acknowledge-reason'}
            onClick={() => setDialog({ kind: 'ack' })}
          >
            {menuLabel('ack')}
          </Button>
          {!host.latched && (
            <span id="acknowledge-reason" className="text-xs text-(--color-text-secondary)">
              Nothing to acknowledge
            </span>
          )}
        </div>
        <Button
          variant="secondary"
          icon={Wrench}
          onClick={() => setDialog({ kind: inMaintenance ? 'maintStop' : 'maintStart' })}
        >
          {menuLabel(inMaintenance ? 'maintStop' : 'maintStart')}
        </Button>
        {host.slurm !== null &&
          (outOfProduction ? (
            <Button variant="secondary" icon={CirclePlay} onClick={() => runDirect('resume')}>
              {menuLabel('resume')}
            </Button>
          ) : (
            <Button
              variant="secondary"
              icon={CirclePause}
              onClick={() => setDialog({ kind: 'drain' })}
            >
              {menuLabel('drain')}
            </Button>
          ))}
        <PowerMenu
          onPick={(action: PowerAction) => {
            const key = POWER_KEYS[action];
            if (key in CONFIRM_ASKS) setDialog({ kind: key as ConfirmKey });
            else runDirect(key as DirectKey);
          }}
        />
        <Button
          variant="secondary"
          icon={MessageSquare}
          onClick={() => setDialog({ kind: 'note' })}
        >
          {menuLabel('note')}
        </Button>
        {role === 'admin' && (
          <>
            <Button variant="secondary" icon={Layers} disabled>
              Edit inventory
            </Button>
            <Badge size="sm">Coming next</Badge>
          </>
        )}
      </div>
      {canAct && reasonAsk !== null && (
        <ReasonDialog
          title={reasonAsk.title(hosts)}
          text={reasonAsk.text}
          label={reasonAsk.field}
          max={reasonAsk.max}
          noLeadingDash={reasonAsk.noLeadingDash}
          intent={reasonAsk.danger ? 'danger' : undefined}
          confirmLabel={reasonAsk.confirm}
          onClose={() => setDialog(null)}
          onConfirm={(reason) =>
            run(actionToast(reasonAsk.name, hosts), () => reasonAsk.send(act, hosts, reason))
          }
        />
      )}
      {canAct && dialog?.kind === 'note' && (
        <ReasonDialog
          title={NOTE_ASK.title(host.name)}
          text={NOTE_ASK.text}
          label={NOTE_ASK.field}
          max={NOTE_ASK.max}
          confirmLabel={NOTE_ASK.confirm}
          onClose={() => setDialog(null)}
          onConfirm={(text) => {
            setDialog(null);
            storeWrite(`Note added to ${host.name}`, () => store.addNote(host.name, text, USER));
          }}
        />
      )}
      {canAct && confirmAsk !== null && (
        <Modal.Alert
          open
          intent="danger"
          title={confirmAsk.title(hosts)}
          message={confirmAsk.text(hosts)}
          cancelLabel="Cancel"
          labels={{ confirm: confirmAsk.confirm }}
          onClose={() => setDialog(null)}
          onConfirm={() =>
            run(actionToast(confirmAsk.name, hosts), () => confirmAsk.send(act, hosts))
          }
        />
      )}
    </>
  );
}
