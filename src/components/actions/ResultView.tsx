import { Button, Modal, ProgressBar, Spinner } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useMatch, useNavigate } from 'react-router';
import { formatClock, formatWhen, useTimeZone } from '../../app/time';
import type { ActionJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { ScrollRegion } from '../ScrollRegion';
import { actionTitle, journalLead, type DialogKey } from './actionText';
import type { MaintenanceStep, SentAction } from './useBatches';

/** An action the dialog sent: never Probe now, a button with no dialog. */
export type DialogSent = SentAction & { key: DialogKey };

type RowState = 'done' | 'failed' | 'pending';

interface Row {
  host: string;
  state: RowState;
  /**
   * The pack's detail; why it was not sent, for a batch or a take-out's maintenance; or, for a node
   * not done yet, when its batch goes, or "drained, maintenance next" between a take-out's two steps.
   */
  text: string | null;
}

// What the mark says to a screen reader, before the row's text.
const STATE_WORD: Record<RowState, string> = {
  done: 'Done',
  failed: 'Failed',
  pending: 'Not done yet',
};

const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;

/** What a node reads when its job ended with no result for it: failed, so the result can end. */
const NO_RESULT = 'The job ended with no result for this node.';

/** A take-out's node between its two steps. */
const MAINTENANCE_NEXT = 'drained, maintenance next';

function rowOf(host: string, job: ActionJob | undefined, pending: string | null): Row {
  const result = job?.results[host];
  if (result !== undefined) {
    return { host, state: result.ok ? 'done' : 'failed', text: result.detail };
  }
  if (job !== undefined && job.state !== 'running') {
    return { host, state: 'failed', text: NO_RESULT };
  }
  return { host, state: 'pending', text: pending };
}

/**
 * A take-out's node: its drain's row until the drain took it, then "drained, maintenance next", and
 * done once maintenance started on it. A maintenance not sent fails it with why.
 */
function takeOutRow(
  host: string,
  drain: ActionJob | undefined,
  maintenance: MaintenanceStep,
  jobs: ReadonlyMap<string, ActionJob>
): Row {
  const drained = rowOf(host, drain, null);
  if (drained.state !== 'done') return drained;
  if (maintenance.refused !== null) return { host, state: 'failed', text: maintenance.refused };
  const job = maintenance.job === null ? undefined : jobs.get(maintenance.job);
  return rowOf(host, job, MAINTENANCE_NEXT);
}

/**
 * Where each node of the action is, in the order sent: its job's result, else not done yet. A
 * batched node says its batch and when it goes, or went; a batch left unsent fails with why. A
 * take-out's node follows its drain, then its maintenance. An action on Alertmanager has no job:
 * every node is done, with what Alertmanager answered.
 */
function rowsOf(
  sent: DialogSent,
  jobs: ReadonlyMap<string, ActionJob>,
  timeZone: string | undefined
): Row[] {
  const { answered, batches, maintenance } = sent;
  if (answered !== null) {
    return sent.hosts.map((host) => ({ host, state: 'done', text: answered[host] ?? null }));
  }
  if (maintenance !== null) {
    return sent.hosts.map((host) => takeOutRow(host, jobs.get(sent.id), maintenance, jobs));
  }
  if (batches === null) return sent.hosts.map((host) => rowOf(host, jobs.get(sent.id), null));
  return batches.flatMap((batch, i) => {
    if (batch.refused !== null) {
      return batch.hosts.map((host) => ({ host, state: 'failed' as const, text: batch.refused }));
    }
    const job = batch.job === null ? undefined : jobs.get(batch.job);
    const when = `Batch ${i + 1} of ${batches.length}, at ${formatClock(batch.sentAt ?? batch.due, timeZone)}`;
    return batch.hosts.map((host) => rowOf(host, job, when));
  });
}

function Mark({ state }: { state: RowState }) {
  if (state === 'done') {
    return <CircleCheck aria-hidden className="size-4 text-green-600 dark:text-green-400" />;
  }
  if (state === 'failed') {
    return <CircleX aria-hidden className="size-4 text-red-600 dark:text-red-400" />;
  }
  // The row says it: the spinner's own status would say "Loading" once per node.
  return (
    <div aria-hidden="true">
      <Spinner size="xs" />
    </div>
  );
}

/**
 * What an action sent from the dialog did, node by node, read from its pack jobs as they report:
 * done with the pack's detail, failed, or not done yet. The tally is read once, when no node is
 * left to wait for. Each failed row's Retry, "Retry the N failed" and "Open c304" come then, but
 * not "Open c304" on c304's own page. Closing stops nothing: the jobs go on, and a take-out's
 * maintenance with them.
 */
export function ResultView({
  sent,
  onRetry,
  onClose,
  resultNote,
}: {
  sent: DialogSent;
  /** Sends the action again on these nodes, with the same reason. */
  onRetry(hosts: string[]): void;
  onClose(): void;
  /** A line under the journal's, from the screen that sent it: "c[301-304] are now yours." */
  resultNote?: ReactNode;
}) {
  const actions = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const navigate = useNavigate();
  // The host whose page is open, whatever its section, if any: "Open c017" there would open the
  // page already shown.
  const here = useMatch('/hosts/:name/*')?.params.name ?? null;
  const jobs = useMemo(() => new Map(actions.map((job) => [job.id, job])), [actions]);
  const rows = rowsOf(sent, jobs, timeZone);
  const done = rows.filter((row) => row.state === 'done').length;
  const failed = rows.filter((row) => row.state === 'failed').map((row) => row.host);
  const finished = done + failed.length === rows.length;
  const tally = `${done} of ${rows.length} done`;
  const close = useRef<HTMLButtonElement>(null);
  // Confirm went with the form: the focus goes to Close, not to the page under the dialog.
  useEffect(() => close.current?.focus(), []);

  return (
    <>
      <Modal.Header
        title={`${actionTitle(sent.key, sent.hosts)}: ${tally}`}
        description={`Sent at ${formatWhen(sent.sentAt, now, timeZone)} by ${sent.by}`}
        onClose={onClose}
      />
      {/* The rows scroll between the title and the buttons, as the form's body does. With every
          node done no Retry is left among them: the region itself is the tab stop. */}
      <ScrollRegion label={actionTitle(sent.key, sent.hosts)}>
        <Modal.Body className="space-y-3">
          <ProgressBar
            value={done}
            max={rows.length}
            intent="success"
            size="sm"
            aria-label="Nodes done"
          />
          <ul aria-label="Nodes" className="divide-y divide-(--color-border)">
            {rows.map((row) => (
              <li
                key={row.host}
                className="grid grid-cols-[4rem_1rem_1fr_auto] items-center gap-2 py-1.5 text-sm"
              >
                <span className="font-mono">{row.host}</span>
                <Mark state={row.state} />
                <span>
                  <span className="sr-only">
                    {STATE_WORD[row.state]}
                    {row.text === null ? '' : ': '}
                  </span>
                  {row.text}
                </span>
                {/* A retry is a new result: while a node is left to wait for, or a batch to send,
                    it would hide the one being watched. */}
                {finished && row.state === 'failed' && (
                  <Button
                    variant="secondary"
                    size="xs"
                    aria-label={`Retry ${row.host}`}
                    onClick={() => onRetry([row.host])}
                  >
                    Retry
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <p className="rounded-lg border border-(--color-border) bg-(--color-bg-base) px-3 py-2 text-sm">
            Journal: <strong className="font-semibold">{journalLead(sent)}</strong>,{' '}
            {`"${sent.reason}"`}
          </p>
          {resultNote ? <p className="text-sm">{resultNote}</p> : null}
          {/* Read once: empty while a node is left to wait for. */}
          <p role="status" className="sr-only">
            {finished ? tally : ''}
          </p>
        </Modal.Body>
      </ScrollRegion>
      <Modal.Footer>
        {finished && failed.length > 1 && (
          <Button variant="secondary" onClick={() => onRetry(failed)}>
            Retry the {failed.length} failed
          </Button>
        )}
        {finished && failed.length === 1 && failed[0] !== here && (
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              void navigate(`/hosts/${failed[0]}`);
            }}
          >
            Open {failed[0]}
          </Button>
        )}
        <Button ref={close} onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </>
  );
}
