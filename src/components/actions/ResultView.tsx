import { Button, Modal, ProgressBar } from '@sckyzo/cosmos-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMatch, useNavigate } from 'react-router';
import { formatClock, formatWhen, useTimeZone } from '../../app/time';
import type { ActionJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { breakable } from '../breakable';
import { actionTitle, journalLead, type DialogKey } from './actionText';
import { callName, notSentText } from './guards';
import { OutcomeRows } from './OutcomeRows';
import { hasBatchesLeft, useBatches, type MaintenanceStep, type SentAction } from './useBatches';

/** An action the dialog sent: never Probe now, a button with no dialog. */
export type DialogSent = SentAction & { key: DialogKey };

/** `waiting`: its batch is not sent yet. */
type RowState = 'done' | 'failed' | 'running' | 'waiting';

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
  running: 'Not done yet',
  waiting: 'Not done yet',
};

const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;

/** What a node reads when its job ended with no result for it: failed, so the result can end. */
const NO_RESULT = 'The job ended with no result for this node.';

/** A take-out's node between its two steps. */
const MAINTENANCE_NEXT = 'drained, maintenance next';

function rowOf(host: string, job: ActionJob | undefined, text: string | null): Row {
  const result = job?.results[host];
  if (result !== undefined) {
    return { host, state: result.ok ? 'done' : 'failed', text: result.detail };
  }
  if (job !== undefined && job.state !== 'running') {
    return { host, state: 'failed', text: NO_RESULT };
  }
  return { host, state: 'running', text };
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
    const id = batch.job;
    const at = batch.sentAt ?? batch.due;
    const time =
      id === null && sent.asking
        ? 'not sent'
        : at === null
          ? 'once the one before has ended'
          : `at ${formatClock(at, timeZone)}`;
    const when = `${callName(sent.key) === 'part' ? 'Part' : 'Batch'} ${i + 1} of ${batches.length}, ${time}`;
    if (id === null)
      return batch.hosts.map((host) => ({ host, state: 'waiting' as const, text: when }));
    return batch.hosts.map((host) => rowOf(host, jobs.get(id), when));
  });
}

/**
 * What an action sent from the dialog did, node by node, read from its pack jobs as they report:
 * done with the pack's detail, failed, or not done yet. The tally is read once, when no node is
 * left to wait for. Each failed row's Retry, "Retry the N failed" and "Open c304" come then, but
 * not "Open c304" on c304's own page. Closing stops nothing: the jobs go on, and a take-out's
 * maintenance with them; the batches left of a power change stop with "Stop the rest", as in their
 * toast, which waits until the result closes.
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
  // Its jobs as last seen: the packs keep the last ones only, and a whole cluster starts more.
  const [jobs, setJobs] = useState<ReadonlyMap<string, ActionJob>>(() => new Map());
  const mine = useMemo(() => new Set(sent.jobs), [sent.jobs]);
  const news = actions.filter((job) => mine.has(job.id) && jobs.get(job.id) !== job);
  if (news.length > 0) setJobs(new Map([...jobs, ...news.map((job) => [job.id, job] as const)]));
  const rows = rowsOf(sent, jobs, timeZone);
  const done = rows.filter((row) => row.state === 'done').length;
  const failed = rows.filter((row) => row.state === 'failed').map((row) => row.host);
  const finished = done + failed.length === rows.length;
  // A retry is a new result: while a node is left to wait for, or a batch to send, it would hide the
  // one being watched.
  const canRetry = (row: Row) => finished && row.state === 'failed';
  const tally = `${done} of ${rows.length} done`;
  const close = useRef<HTMLButtonElement>(null);
  // Confirm went with the form: the focus goes to Close, not to the page under the dialog.
  useEffect(() => close.current?.focus(), []);
  const { open, stop, resume } = useBatches();
  useEffect(() => open(sent.id), [open, sent.id]);
  // The button pressed goes away with what it answers: Close takes the focus.
  const answer = (act: (id: string) => void) => {
    act(sent.id);
    close.current?.focus();
  };
  const left = hasBatchesLeft(sent);
  // The buttons at the top also go by themselves, with the last batch or after a long sleep.
  useEffect(() => {
    if (document.activeElement === document.body) close.current?.focus();
  }, [left, sent.asking]);

  return (
    <>
      <Modal.Header
        title={`${actionTitle(sent.key, sent.hosts)}: ${tally}`}
        description={`Sent at ${formatWhen(sent.sentAt, now, timeZone)} by ${sent.by}`}
        onClose={onClose}
      />
      {/* Out of the body: it stays as the rows scroll, and the alerts of a phone, which show at the
          bottom of the screen, do not cover it. */}
      <div className="shrink-0 space-y-3 px-5 pt-4 pb-3">
        <div className="flex items-center gap-4">
          <ProgressBar
            value={done}
            max={rows.length}
            intent="success"
            size="sm"
            aria-label="Nodes done"
            className="min-w-0 flex-1"
          />
          {left && !sent.asking && (
            <Button variant="secondary" className="shrink-0" onClick={() => answer(stop)}>
              Stop the rest
            </Button>
          )}
        </div>
        {sent.asking && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="me-auto text-sm">
              {notSentText(rows.filter((row) => row.state === 'waiting').length)}: this tab was
              asleep.
            </p>
            {/* Always side by side: under the question when they do not fit beside it. */}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => answer(resume)}>
                Send them
              </Button>
              <Button variant="secondary" onClick={() => answer(stop)}>
                Leave them
              </Button>
            </div>
          </div>
        )}
      </div>
      <Modal.Body className="space-y-3 pt-0">
        <OutcomeRows
          rows={rows}
          itemOf={(row) => ({
            id: row.host,
            name: <span className="font-mono">{row.host}</span>,
            status: row.state === 'waiting' ? 'pending' : row.state,
            statusLabel: STATE_WORD[row.state],
            detail: row.text,
            action: canRetry(row) ? (
              <Button
                variant="secondary"
                size="xs"
                aria-label={`Retry ${row.host}`}
                onClick={() => onRetry([row.host])}
              >
                Retry
              </Button>
            ) : undefined,
          })}
          hasButton={canRetry}
        />
        <p className="rounded-lg border border-(--color-border) bg-(--color-bg-base) px-3 py-2 text-sm wrap-anywhere">
          Journal: <strong className="font-semibold">{breakable(journalLead(sent))}</strong>,{' '}
          {`"${sent.reason}"`}
        </p>
        {resultNote ? <p className="text-sm wrap-anywhere">{resultNote}</p> : null}
        {/* Read once: empty while a node is left to wait for. */}
        <p role="status" className="sr-only">
          {finished ? tally : ''}
        </p>
      </Modal.Body>
      <Modal.Footer className="flex-wrap">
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
