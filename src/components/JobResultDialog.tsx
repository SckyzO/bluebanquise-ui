import {
  AlertBanner,
  Badge,
  Button,
  Clipboard,
  Modal,
  NodeStateBar,
  Tag,
} from '@sckyzo/cosmos-react';
import { Check } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useMatch, useNavigate } from 'react-router';
import { focusIfLost } from '../app/focus';
import { useRole } from '../app/role';
import { PACK_NAMES, actionName } from '../data/actionNames';
import { doneHosts, failedHosts, failuresOf, hasNoResult, tallyOf } from '../data/jobResult';
import type { ActionJob, Snapshot } from '../data/model';
import { fold } from '../data/nodeset';
import { useSnapshot } from '../data/source';
import { breakable } from './breakable';
import { ShortJobId } from './JobId';
import { Moment } from './table/cells';
import { pageOf } from './table/pageOf';

const selectNow = (s: Snapshot) => s.now;

const nodes = (n: number) => (n === 1 ? '1 node' : `${n} nodes`);

const STATES = [
  { id: 'failed', label: 'Failed', intent: 'danger' as const },
  { id: 'done', label: 'Done', intent: 'success' as const },
];

/** What opens the page of these nodes, and closes the dialog; null when there is none to open. */
function useOpen(onClose: () => void) {
  const navigate = useNavigate();
  const { canRead } = useRole();
  // The host whose page is under the dialog: "Open c017" there would open the page already shown.
  const here = useMatch('/hosts/:name/*')?.params.name;
  return (hosts: string[]): (() => void) | null => {
    const page = pageOf(hosts, fold(hosts), canRead);
    if (page === null || (hosts.length === 1 && hosts[0] === here)) return null;
    return () => {
      onClose();
      void navigate(page);
    };
  };
}

/** The nodes that share `reason`: each opens its page, and they are copied or opened together. */
function Nodes({
  reason,
  hosts,
  intent,
  onClose,
}: {
  /** Cut where it names the node, as `Failure`. */
  reason: string[];
  hosts: string[];
  intent: 'danger' | 'warning';
  onClose(): void;
}) {
  const reasonId = useId();
  const open = useOpen(onClose)(hosts);
  const { canRead } = useRole();
  // The last copy, and whether the browser did it; `n` tells it from the one before, to say it again.
  const [copy, setCopy] = useState<{ n: number; done: boolean } | null>(null);
  const onCopy = (done: boolean) => setCopy((last) => ({ n: (last?.n ?? 0) + 1, done }));
  const many = hosts.length > 1;
  return (
    <div
      role="group"
      aria-labelledby={reasonId}
      className="rounded-lg border border-(--color-border) bg-(--color-bg-base) p-4"
    >
      <div className="flex items-start gap-2.5">
        <Badge intent={intent} className="shrink-0">
          {nodes(hosts.length)}
        </Badge>
        <p id={reasonId} className="min-w-0 text-sm font-medium wrap-anywhere">
          {reason.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="text-(--color-text-secondary) italic">node</span>}
              {part}
            </Fragment>
          ))}
        </p>
      </div>
      {many && (
        // The router prevents the browser's own answer to the clicks it follows, and to no other: the
        // dialog stays for a node opened in another tab.
        <ul
          aria-label="Nodes"
          className="mt-3 flex flex-wrap gap-1.5"
          onClick={(e) => {
            if (e.defaultPrevented) onClose();
          }}
        >
          {hosts.map((host) => (
            <li key={host} className="min-w-0">
              <Tag
                size="sm"
                className="font-mono [&_a]:no-underline"
                href={pageOf([host], host, canRead) ?? undefined}
              >
                {host}
              </Tag>
            </li>
          ))}
        </ul>
      )}
      {(many || open !== null) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {many && (
            <Clipboard
              variant="button"
              buttonVariant="secondary"
              buttonSize="xs"
              value={fold(hosts)}
              labels={{ copy: `Copy the ${hosts.length}`, copied: 'Copied', failed: 'Failed' }}
              onCopy={() => onCopy(true)}
              onError={() => onCopy(false)}
            />
          )}
          {open !== null && (
            <Button variant="secondary" size="xs" onClick={open}>
              {many ? 'Open in Hosts' : `Open ${hosts[0]}`}
            </Button>
          )}
          {copy !== null && !copy.done && (
            <p key={copy.n} role="alert" className="text-xs text-red-700 dark:text-red-400">
              The browser refused the copy. Select the names and copy them.
            </p>
          )}
          <p role="status" className="sr-only">
            {copy !== null && copy.done && <span key={copy.n}>Copied</span>}
          </p>
        </div>
      )}
    </div>
  );
}

/** How many nodes are done, with their names once asked for, or at once when nothing failed. */
function Done({ hosts, shown }: { hosts: string[]; shown: boolean }) {
  const [asked, setAsked] = useState(false);
  const names = useRef<HTMLParagraphElement>(null);
  // The button goes with the click: the names it gave take its focus.
  useEffect(() => {
    if (asked) names.current?.focus();
  }, [asked]);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-sm">
      <Check aria-hidden="true" className="size-4 text-green-600 dark:text-green-400" />
      <span>{nodes(hosts.length)} done</span>
      {shown || asked ? (
        <p
          ref={names}
          tabIndex={-1}
          className="basis-full font-mono wrap-anywhere text-(--color-text-secondary) outline-none"
        >
          {breakable(fold(hosts))}
        </p>
      ) : (
        <Button variant="link" size="sm" onClick={() => setAsked(true)}>
          Show {hosts.length === 1 ? 'it' : `the ${hosts.length}`}
        </Button>
      )}
    </div>
  );
}

/**
 * What a finished job did, whoever asked for it: the nodes that failed, under the reason of each,
 * and how many are done. A pack that gave no result for any node is said so, with its message: some
 * of them may have been done.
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
  const now = useSnapshot(selectNow);
  const { user } = useRole();
  const close = useRef<HTMLButtonElement>(null);
  // The badge that opened it can be gone: a new action pushed its row out.
  useEffect(() => focusIfLost, []);
  const openPage = useOpen(onClose);
  const lost = hasNoResult(job);
  const failed = failedHosts(job);
  const done = doneHosts(job);
  const failures = lost ? [] : failuresOf(job);
  // With one reason, its box has the button.
  const openFailed = failures.length > 1 ? openPage(failed) : null;
  return (
    <Modal open onClose={onClose} size="xl" initialFocus={close} returnFocus={returnFocus}>
      <Modal.Header
        title={`${actionName(job.pack, job.action)}: ${tallyOf(job)}`}
        description={
          <>
            {PACK_NAMES[job.pack]} · asked by {job.by === user ? 'you' : job.by} ·{' '}
            <Moment at={job.started} now={now} /> · job <ShortJobId id={job.id} />
          </>
        }
        onClose={onClose}
      />
      <Modal.Body className="space-y-3">
        {lost && (
          <>
            <AlertBanner
              intent="warning"
              title={`The ${PACK_NAMES[job.pack]} pack gave no result`}
              className="wrap-anywhere"
            >
              {job.message}
            </AlertBanner>
            <Nodes
              reason={[
                job.hosts.length === 1
                  ? 'This node may have been done. Its state now is on its page.'
                  : 'Some of these nodes may have been done. Their state now is on their page.',
              ]}
              hosts={job.hosts}
              intent="warning"
              onClose={onClose}
            />
          </>
        )}
        {!lost && job.hosts.length > 1 && (
          <NodeStateBar states={STATES} counts={{ failed: failed.length, done: done.length }} />
        )}
        {failures.map(({ reason, hosts }) => (
          <Nodes key={hosts[0]} reason={reason} hosts={hosts} intent="danger" onClose={onClose} />
        ))}
        {done.length > 0 && <Done hosts={done} shown={failed.length === 0} />}
        {job.reason !== '' && (
          <p className="px-1 text-sm wrap-anywhere text-(--color-text-secondary)">
            {`Reason given: "${job.reason}"`}
          </p>
        )}
      </Modal.Body>
      <Modal.Footer className="flex-wrap">
        {openFailed !== null && (
          <Button variant="secondary" onClick={openFailed}>
            Open the {failed.length} in Hosts
          </Button>
        )}
        <Button ref={close} onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
