import { AlertBanner, Button, Modal, RelativeTime } from '@sckyzo/cosmos-react';
import { CircleStop, List, Play, RefreshCw, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { PACK_NAMES } from '../../data/actionNames';
import { countText } from '../../data/clusterSize';
import type { ActionJob } from '../../data/model';
import { selectActions, selectNow, useSnapshot } from '../../data/source';
import type { callName } from './guards';
import { Counted, Done, NodesBox } from './ResultGroups';
import {
  callsOf,
  countOf,
  hasNoTime,
  isOver,
  nextText,
  resultOf,
  sizeOf,
  type Sent,
} from './sentResult';
import { hasBatchesLeft, useBatches } from './useBatches';
import { useOpen } from './useOpen';

/** The most reasons with a box each; past it, one box holds the nodes of the others. */
const REASONS_SHOWN = 50;

/** The reason without its node: a second node that fails for it must not make another box. */
const keyOf = (reason: string[], hosts: string[]) =>
  (hosts.length === 1 ? reason.flatMap((part) => part.split(hosts[0]!)) : reason).join('\n');

/**
 * The result of an action, the same as it goes, after it and from the bell: in the title, how many
 * nodes are done or failed; then a box per group of nodes that are at the same point, the ones that
 * failed under the reason of each; then the ones that are done, in one line. It reads the one job of
 * the action, or the several of its batches or of its two steps, as they report. A pack that says
 * nothing of a node before the end is never given a count, and the nodes of a job that ended with no
 * result are not said to have failed.
 *
 * "Retry" and "Send them" come once no node is left to wait for: each starts a new result, which would
 * hide the one being watched. Closing stops nothing: the jobs go on, and a take-out's maintenance with
 * them; the batches left of a power change stop with "Stop the rest", as in their toast. While it is
 * open, no toast says what it shows.
 */
export function ResultView({
  sent,
  name,
  systems,
  call,
  seen = [],
  again,
  onClose,
  resultNote,
}: {
  sent: Sent;
  /** The name of the action: "Power reset". */
  name: string;
  /** Where it went: "Slurm". */
  systems: readonly string[];
  /** What each of its requests is named, when it takes several. */
  call: ReturnType<typeof callName>;
  /** Its jobs as last seen: the packs may list some of them no longer. */
  seen?: readonly ActionJob[];
  /**
   * Sends the action again on these nodes, with the same reason; null when who reads cannot on that
   * many. Absent for an action that has no dialog.
   */
  again?(hosts: string[]): (() => void) | null;
  onClose(): void;
  /**
   * A line under the reason, from the screen that sent it: "c[301-304] are now assigned to you."
   */
  resultNote?: ReactNode;
}) {
  const actions = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { user } = useRole();
  const openPage = useOpen(onClose);
  const { open, stop, resume } = useBatches();
  // Kept here: the packs keep the last ones only, and a whole cluster starts more.
  const [jobs, setJobs] = useState<ReadonlyMap<string, ActionJob>>(
    () => new Map(seen.map((job) => [job.id, job]))
  );
  const mine = useMemo(() => new Set(sent.jobs), [sent.jobs]);
  const news = actions.filter((job) => mine.has(job.id) && jobs.get(job.id) !== job);
  if (news.length > 0) setJobs(new Map([...jobs, ...news.map((job) => [job.id, job] as const)]));

  const noTime = hasNoTime(sent, now);
  const { hosts, jobs: ids, batches, asking, maintenance, answered, elsewhere } = sent;
  // At each change of its jobs and not at each tick: an action can hold 10,000 nodes.
  const result = useMemo(
    () =>
      resultOf({ hosts, jobs: ids, batches, asking, maintenance, answered, elsewhere }, jobs, {
        call,
        noTime,
        timeZone,
      }),
    [hosts, ids, batches, asking, maintenance, answered, elsewhere, jobs, call, noTime, timeZone]
  );
  const { done, answers, failures, lost, running, waiting, notSent } = result;
  const over = isOver(result, sent);
  const count = countOf(result, sent);
  const calls = callsOf(sent, call);
  const next = nextText(sent, result, jobs, {
    ...{ call, noTime, timeZone },
    isMine: sent.by === user,
  });
  // Of what another page sends, the nodes of the batches to come are known by their count alone.
  const unsent = elsewhere === undefined ? 0 : elsewhere.total - hosts.length;
  const counts = {
    failed: sizeOf(failures),
    done: done.length,
    running: sizeOf(running),
    lost: sizeOf(lost),
    waiting: sizeOf(waiting) + (over ? 0 : unsent),
    notSent: sizeOf(notSent) + (over ? unsent : 0),
  };
  const isOnly = hosts.length === 1;
  const sendAgain = (nodes: string[]) => (over ? (again?.(nodes) ?? null) : null);

  const close = useRef<HTMLButtonElement>(null);
  // Confirm went with the form: the focus goes to Close, not to the page under the dialog.
  useEffect(() => close.current?.focus(), []);
  // Before any other effect: an action that ends as it is sent would have its toast first.
  // Each job that another page started is an action of its own for this tab.
  const openIds = (sent.elsewhere === undefined ? [sent.id] : sent.jobs).join(' ');
  useLayoutEffect(() => {
    const closes = openIds.split(' ').map(open);
    return () => closes.forEach((close) => close());
  }, [open, openIds]);
  // The button pressed goes away with what it answers: Close takes the focus.
  const answer = (act: (id: string) => void) => {
    act(sent.id);
    close.current?.focus();
  };
  const left = hasBatchesLeft(sent);
  // These buttons also go by themselves, with the last batch or after a long sleep.
  useEffect(() => {
    if (document.activeElement === document.body) close.current?.focus();
  }, [left, asking, over]);

  // A pack may give each node a reason of its own.
  const others = failures.slice(REASONS_SHOWN);
  const shownFailures =
    others.length < 2
      ? failures
      : [
          ...failures.slice(0, REASONS_SHOWN),
          {
            reason: [`${countText(others.length)} other reasons`],
            hosts: others.flatMap((failure) => failure.hosts),
          },
        ];
  // With one reason, its box has the buttons.
  const failed = failures.length > 1 ? failures.flatMap((failure) => failure.hosts) : [];
  const openFailed = failed.length > 0 ? openPage(failed) : null;
  const retryFailed = failed.length > 0 ? sendAgain(failed) : null;

  return (
    <>
      <Modal.Header
        title={`${name}: ${count}`}
        description={
          <>
            {systems.join(' and ')} · asked by {sent.by === user ? 'you' : sent.by} ·{' '}
            <RelativeTime value={sent.sentAt} now={now} />
            {calls !== null && ` · ${calls}`}
          </>
        }
        onClose={onClose}
      />
      {/* Out of the body: it stays as the boxes scroll. */}
      {(!isOnly || next !== null) && (
        <div className="shrink-0 space-y-3 px-5 pt-4 pb-3">
          {!isOnly && (
            <Counted
              counts={counts}
              isKnown={result.isKnown}
              waitingLabel={maintenance === null ? 'Not sent yet' : 'Drained'}
            />
          )}
          {next !== null && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="min-w-55 flex-1 text-sm">{next}</p>
              {left && (
                <Button variant="secondary" icon={CircleStop} onClick={() => answer(stop)}>
                  Stop the rest
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      <Modal.Body className={isOnly && next === null ? 'space-y-3' : 'space-y-3 pt-0'}>
        {lost.map(({ job, hosts: on }) => (
          <div key={job.id} className="space-y-3">
            <AlertBanner
              intent="warning"
              title={`The ${PACK_NAMES[job.pack]} pack gave no result`}
              className="wrap-anywhere"
            >
              {job.message}
            </AlertBanner>
            <NodesBox
              look="lost"
              why={[
                on.length === 1
                  ? 'This node may have been done. Its state now is on its page.'
                  : 'Some of these nodes may have been done. Their state now is on their page.',
              ]}
              hosts={on}
              isOnly={isOnly}
              onClose={onClose}
            />
          </div>
        ))}
        {shownFailures.map(({ reason, hosts: on }) => {
          const retry = sendAgain(on);
          return (
            <NodesBox
              key={keyOf(reason, on)}
              look="failed"
              why={reason}
              hosts={on}
              isOnly={isOnly}
              onClose={onClose}
            >
              {retry !== null && (
                <Button variant="secondary" size="xs" icon={RefreshCw} onClick={retry}>
                  Retry {on.length === 1 ? on[0] : `the ${countText(on.length)}`}
                </Button>
              )}
            </NodesBox>
          );
        })}
        {notSent.map(({ why, hosts: on }) => {
          const send = sendAgain(on);
          return (
            <NodesBox
              key={why}
              look="notSent"
              why={[why]}
              hosts={on}
              isOnly={isOnly}
              onClose={onClose}
            >
              {(asking || send !== null) && (
                <Button
                  variant="secondary"
                  size="xs"
                  icon={Play}
                  onClick={asking ? () => answer(resume) : send!}
                >
                  Send {on.length === 1 ? 'it' : 'them'}
                </Button>
              )}
              {asking && (
                <Button variant="secondary" size="xs" icon={X} onClick={() => answer(stop)}>
                  Leave {on.length === 1 ? 'it' : 'them'}
                </Button>
              )}
            </NodesBox>
          );
        })}
        {(['running', 'waiting'] as const).flatMap((look) =>
          result[look].map(({ why, hosts: on }) => (
            <NodesBox
              key={why}
              look={look}
              why={[why]}
              hosts={on}
              isOnly={isOnly}
              onClose={onClose}
            />
          ))
        )}
        {done.length > 0 && (
          <Done hosts={done} answers={answers} shown={done.length === hosts.length} />
        )}
        {sent.reason !== '' && (
          <p className="text-sm wrap-anywhere text-(--color-text-secondary)">
            {`Reason given: "${sent.reason}"`}
          </p>
        )}
        {resultNote ? <p className="text-sm wrap-anywhere">{resultNote}</p> : null}
        {/* Read once: empty while a node is left to wait for. */}
        <p role="status" className="sr-only">
          {over ? count : ''}
        </p>
      </Modal.Body>
      <Modal.Footer
        className={
          openFailed !== null || retryFailed !== null
            ? 'max-sm:flex-col max-sm:items-stretch'
            : undefined
        }
      >
        {openFailed !== null && (
          <Button variant="secondary" icon={List} onClick={openFailed}>
            Open the {countText(failed.length)} in Hosts
          </Button>
        )}
        {retryFailed !== null && (
          <Button variant="secondary" icon={RefreshCw} onClick={retryFailed}>
            Retry the {countText(failed.length)} failed
          </Button>
        )}
        <Button ref={close} variant="secondary" onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </>
  );
}
