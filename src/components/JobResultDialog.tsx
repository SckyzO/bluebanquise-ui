import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { focusIfLost } from '../app/focus';
import { PACK_NAMES, actionName } from '../data/actionNames';
import type { ActionJob } from '../data/model';
import type { RunningAction } from '../data/runningActions';
import { ActionDialog } from './actions/ActionDialog';
import { keyOfJob } from './actions/actionText';
import { ResultView } from './actions/ResultView';
import { useBatches } from './actions/useBatches';

/**
 * What a finished job did, whoever asked for it, in the window that an action has as it is sent
 * (`ResultView`). A job that a dialog of this tab started opens its whole action, with every batch of a
 * power change and both steps of a take-out. The packs do not say that two jobs go together, so the
 * job of anybody else opens alone, and so does each step that a host's page ran.
 */
export function JobResultDialog({
  job,
  running,
  isSending = false,
  returnFocus,
  onClose,
}: {
  job: ActionJob;
  /** The action it started, when it was opened as it ran: its batches so far, and why. */
  running?: RunningAction;
  /** Whether more of its batches may come. */
  isSending?: boolean;
  /** What takes the focus back; without it, what had it before. */
  returnFocus?: RefObject<HTMLElement | null>;
  onClose(): void;
}) {
  const { of, get, seen } = useBatches();
  const [{ mine, key, before }] = useState(() => {
    const mine = of(job.id);
    return {
      mine,
      key: mine?.maintenance ? ('takeOut' as const) : keyOfJob(job),
      before: [job, ...seen(job.id), ...(mine === undefined ? [] : seen(mine.id))],
    };
  });
  // As first opened, or as it stands now when it runs: what another page sends grows.
  const sent = useMemo(() => {
    if (mine !== undefined) return mine;
    const { id, hosts, by, reason, started } = job;
    return {
      ...{ id, hosts, by, reason, sentAt: started, jobs: [id] },
      ...{ batches: null, asking: false, maintenance: null, answered: null },
      ...(running !== undefined && {
        hosts: running.hosts,
        reason: running.reason,
        jobs: running.jobs.map((one) => one.id),
        ...(running.total !== null && {
          elsewhere: { total: running.total, isSending },
        }),
      }),
    };
  }, [mine, job, running, isSending]);
  const jobs = running === undefined ? before : [...before, ...running.jobs];
  // The badge that opened it can be gone: a new action pushed its row out.
  useEffect(() => focusIfLost, []);

  if (key !== null) {
    return (
      <ActionDialog
        item={{ key, hosts: sent.hosts, leftOut: [] }}
        context={null}
        prefill={sent.reason}
        returnFocus={returnFocus}
        onClose={onClose}
        result={{ sent: { ...sent, key }, seen: jobs }}
      />
    );
  }
  return (
    <Modal open onClose={onClose} size="xl" returnFocus={returnFocus}>
      <ResultView
        sent={get(sent.id) ?? sent}
        name={actionName(job.pack, job.action)}
        systems={[PACK_NAMES[job.pack]]}
        call="batch"
        seen={jobs}
        onClose={onClose}
      />
    </Modal>
  );
}
