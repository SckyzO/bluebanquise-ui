import { Badge, Button, Modal, toast } from '@sckyzo/cosmos-react';
import {
  Check,
  CirclePause,
  CirclePlay,
  Layers,
  MessageSquare,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PowerMenu } from '../../components/PowerMenu';
import { ReasonDialog } from '../../components/ReasonDialog';
import { USER, useRole } from '../../app/role';
import type { HostDetail, PowerAction } from '../../data/model';
import { useActions, type Actions } from '../../data/source';
import { drainReasonMax } from '../../data/validate';

// The longest reason or note the Supervision API takes.
const SUPERVISION_MAX = 1000;

type Reasoned = 'ack' | 'maintStart' | 'maintStop' | 'drain' | 'note';

type Ask = {
  title: string;
  text: string;
  label?: string;
  confirm: string;
  max: number;
  noLeadingDash?: boolean;
  danger?: boolean;
  /** Sends the action, and gives the id of its job. */
  send: (act: Actions, host: string, reason: string) => string;
};

// What each action that needs a reason asks, and sends.
const ASKS: Record<Reasoned, (host: string) => Ask> = {
  ack: (host) => ({
    title: `Acknowledge ${host}`,
    text: 'The error stops being latched. If the problem is still there, the next probe pass writes a new Error event.',
    confirm: 'Acknowledge',
    max: SUPERVISION_MAX,
    send: (act, h, reason) => act.ack([h], reason, USER),
  }),
  maintStart: (host) => ({
    title: `Start maintenance on ${host}`,
    text: 'The probe loop skips hosts in maintenance: no event and no action until it ends. On-demand probes still work.',
    confirm: 'Start maintenance',
    max: SUPERVISION_MAX,
    send: (act, h, reason) => act.maintStart([h], reason, USER),
  }),
  maintStop: (host) => ({
    title: `Stop maintenance on ${host}`,
    text: 'The host goes back to the regular probe loop.',
    confirm: 'Stop maintenance',
    max: SUPERVISION_MAX,
    send: (act, h, reason) => act.maintStop([h], reason, USER),
  }),
  drain: (host) => ({
    title: `Drain ${host} in Slurm`,
    text: `Running jobs finish, no new job starts. Slurm records the reason as "[${USER}] <reason>", so sinfo -R tells who drained it.`,
    confirm: 'Drain',
    max: drainReasonMax(USER),
    noLeadingDash: true,
    danger: true,
    send: (act, h, reason) => act.drain([h], reason, USER),
  }),
  note: (host) => ({
    title: `Add a note to ${host}`,
    text: 'Notes go to the Supervision events log of the host.',
    label: 'Note',
    confirm: 'Add note',
    max: SUPERVISION_MAX,
    send: (act, h, reason) => act.note(h, reason, USER),
  }),
};

type Dialog = { kind: Reasoned } | { kind: 'power'; action: 'off' | 'reset' };

/** The actions an operator can run on a host, and the dialogs that ask before they do. */
export function HostActions({ detail }: { detail: HostDetail }) {
  const { host, supervision } = detail;
  const { canAct, role } = useRole();
  const act = useActions();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // The role as of now, for a handler that outlived the render it was made in.
  const canActNow = useRef(canAct);
  useEffect(() => {
    canActNow.current = canAct;
  }, [canAct]);

  // Every action goes through here: a role that lost the right to act sends nothing. A refused
  // action (invalid input, a busy host) says why in a toast; a started one says its job.
  const run = (title: string, send: () => string) => {
    setDialog(null);
    if (!canActNow.current) return;
    try {
      toast.success(title, { description: `Job ${send()} started` });
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      toast.error(`${title}: refused`, { description: e.message });
    }
  };

  const ask = dialog !== null && dialog.kind !== 'power' ? ASKS[dialog.kind](host.name) : null;
  const inMaintenance = supervision.maintenance !== null;
  const outOfProduction = host.slurm === 'drain' || host.slurm === 'down';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          icon={RefreshCw}
          onClick={() => run('Probe now', () => act.probe([host.name], USER))}
        >
          Probe now
        </Button>
        <Button
          variant="secondary"
          icon={Check}
          disabled={!host.latched}
          title={host.latched ? undefined : 'Nothing to acknowledge'}
          onClick={() => setDialog({ kind: 'ack' })}
        >
          Acknowledge
        </Button>
        <Button
          variant="secondary"
          icon={Wrench}
          onClick={() => setDialog({ kind: inMaintenance ? 'maintStop' : 'maintStart' })}
        >
          {inMaintenance ? 'Stop maintenance' : 'Start maintenance'}
        </Button>
        {host.slurm !== null &&
          (outOfProduction ? (
            <Button
              variant="secondary"
              icon={CirclePlay}
              onClick={() => run('Resume', () => act.resume([host.name], USER))}
            >
              Resume
            </Button>
          ) : (
            <Button
              variant="secondary"
              icon={CirclePause}
              onClick={() => setDialog({ kind: 'drain' })}
            >
              Drain
            </Button>
          ))}
        <PowerMenu
          onPick={(action: PowerAction) =>
            action === 'off' || action === 'reset'
              ? setDialog({ kind: 'power', action })
              : run(`Power ${action}`, () => act.power([host.name], action, USER))
          }
        />
        <Button
          variant="secondary"
          icon={MessageSquare}
          onClick={() => setDialog({ kind: 'note' })}
        >
          Add note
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
      {canAct && ask !== null && dialog !== null && dialog.kind !== 'power' && (
        <ReasonDialog
          title={ask.title}
          text={ask.text}
          label={ask.label}
          max={ask.max}
          noLeadingDash={ask.noLeadingDash}
          intent={ask.danger ? 'danger' : undefined}
          confirmLabel={ask.confirm}
          onClose={() => setDialog(null)}
          onConfirm={(reason) => run(ask.confirm, () => ask.send(act, host.name, reason))}
        />
      )}
      {canAct && dialog?.kind === 'power' && (
        <Modal.Alert
          open
          intent="danger"
          title={`${dialog.action === 'off' ? 'Power off' : 'Power reset'} ${host.name}?`}
          message={`Running jobs on it are killed. Operation runs bluebanquise-power ${host.name} power ${dialog.action}.`}
          cancelLabel="Cancel"
          labels={{ confirm: dialog.action === 'off' ? 'Power off' : 'Reset' }}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            const { action } = dialog;
            run(`Power ${action}`, () => act.power([host.name], action, USER));
          }}
        />
      )}
    </>
  );
}
