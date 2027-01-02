import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, useState, type RefObject } from 'react';
import { focusIfLost } from '../app/focus';
import { PACK_NAMES, actionName } from '../data/actionNames';
import type { ActionJob } from '../data/model';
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
  returnFocus,
  onClose,
}: {
  job: ActionJob;
  /** What takes the focus back; without it, what had it before. */
  returnFocus?: RefObject<HTMLElement | null>;
  onClose(): void;
}) {
  const { of, get, seen } = useBatches();
  const [{ sent, key, jobs }] = useState(() => {
    const mine = of(job.id);
    const { id, hosts, by, reason, started } = job;
    const alone = {
      id,
      hosts,
      by,
      reason,
      sentAt: started,
      jobs: [id],
      batches: null,
      asking: false,
      maintenance: null,
      answered: null,
    };
    return {
      sent: mine ?? alone,
      key: mine?.maintenance ? ('takeOut' as const) : keyOfJob(job),
      jobs: [job, ...seen(id), ...(mine === undefined ? [] : seen(mine.id))],
    };
  });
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
