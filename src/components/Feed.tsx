import { ActivityFeed, RelativeTime } from '@sckyzo/cosmos-react';
import type { ReactElement, ReactNode } from 'react';
import { PACK_NAMES, actionName, jobTitle } from '../data/actionNames';
import { countText } from '../data/clusterSize';
import type { GroupedEvent } from '../data/groupEvents';
import { OWN_EVENTS, type Happened } from '../data/happened';
import { hasNoResult, tallyOf } from '../data/jobResult';
import type { ActionJob, ClusterEvent, SourceId } from '../data/model';
import { fold } from '../data/nodeset';
import { SOURCE_NAMES } from '../data/sourceNames';
import { ACTION_LOOK, EVENT_LOOKS, FAILED_LOOK, kindLabel, type Look } from './eventLooks';
import { SetInText } from './table/cells';
import { pageOf } from './table/pageOf';

// The packs and Alertmanager are named by their source; a person is named after it.
const AUTOMATIC = new Set(['alertmanager', 'supervision']);

const nameOf = (src: SourceId) => SOURCE_NAMES.find(({ id }) => id === src)!.name;

/** Gets a job that failed, and what opened its result, to give it the focus back. */
type OnOpen = (job: ActionJob, opener: HTMLElement) => void;

// A function, not a component: `ActivityFeed` marks its last direct child, so the row must be the
// `ActivityFeed.Item` itself.
function item({
  id,
  look: { icon, intent },
  title,
  hosts,
  who,
  ts,
  now,
  children,
}: {
  id: string;
  look: Look;
  title: string;
  hosts: string[];
  who: string;
  ts: number;
  now: number;
  children: ReactNode;
}): ReactElement {
  return (
    <ActivityFeed.Item
      key={id}
      icon={icon}
      intent={intent}
      timestamp={<RelativeTime value={ts} now={now} />}
    >
      <span className="block text-xs text-(--color-text-secondary)">
        <span className="me-1 text-sm font-medium text-(--color-text-primary)">{title}</span>{' '}
        {hosts.length > 0 && (
          <>
            <span className="me-1 text-sm">
              {/* The list is an operator's, who reads the page of a host. */}
              <SetInText hosts={hosts} href={pageOf(hosts, fold(hosts), true)} />
            </span>{' '}
          </>
        )}
        {who}
      </span>
      {children}
    </ActivityFeed.Item>
  );
}

/** An action of the audit, under the name of Supervision's event or of the job it stands for. */
function auditLooks(src: SourceId, { action, accepted }: NonNullable<ClusterEvent['audit']>) {
  const kind = src === 'supervision' ? OWN_EVENTS[action] : undefined;
  const wire = action.replace('.', ' ');
  const name = actionName(src as ActionJob['pack'], wire);
  return {
    title: kind !== undefined ? kindLabel(kind) : name === wire ? action : name,
    look: !accepted ? FAILED_LOOK : kind !== undefined ? EVENT_LOOKS[kind] : ACTION_LOOK,
  };
}

/** What the pack says of it, without the id of its job, which nobody reads. */
function auditText({ accepted, message, jobId }: NonNullable<ClusterEvent['audit']>): string {
  const said =
    jobId === null
      ? message
      : message
          .replace(`, job ${jobId}`, '')
          .replace(`Job ${jobId}`, '')
          .replace(/^, reason: /, '');
  return accepted ? said : `Refused: ${said}`;
}

function eventItem(ev: GroupedEvent, now: number): ReactElement {
  const { audit, src, hosts, host } = ev;
  const { title, look } =
    audit === undefined
      ? { title: kindLabel(ev.kind), look: EVENT_LOOKS[ev.kind] }
      : auditLooks(src, audit);
  const said = audit === undefined ? ev.text : auditText(audit);
  // The text names the first host: for a group, it names the node set of the group instead, so the
  // sentence stays whole ("BMC of c[001-003] does not answer").
  const text = hosts.length > 1 && host !== null ? said.replaceAll(host, fold(hosts)) : said;
  const who = `${nameOf(src)}${AUTOMATIC.has(ev.user) ? '' : ` by ${ev.user}`}`;
  return item({
    ...{ id: ev.id, look, title, hosts, who, ts: ev.ts, now },
    children: text !== '' && (
      <span
        className="line-clamp-2 text-xs wrap-anywhere text-(--color-text-secondary)"
        title={text}
      >
        {text}
      </span>
    ),
  });
}

function runningText({ done, hosts }: ActionJob): string {
  // A real pack counts none before the end.
  if (done > 0) return `${countText(done)} of ${countText(hosts.length)} done`;
  return hosts.length === 1 ? 'Running' : `Running on ${countText(hosts.length)} nodes`;
}

function Result({ job, onOpen }: { job: ActionJob; onOpen: OnOpen }) {
  if (job.state === 'running') return runningText(job);
  if (job.state === 'success') return 'Success';
  const tally = tallyOf(job);
  // It starts with the name of the node, or with a word.
  const text =
    job.hosts.length === 1 && !hasNoResult(job)
      ? tally
      : `${tally.charAt(0).toUpperCase()}${tally.slice(1)}`;
  return (
    <button
      type="button"
      aria-label={`${text}, open the result of ${jobTitle(job)}`}
      aria-haspopup="dialog"
      className="focus-visible:focus-indicator cursor-pointer rounded-xs text-red-700 underline-offset-2 hover:underline dark:text-red-400"
      onClick={(e) => onOpen(job, e.currentTarget)}
    >
      {text}
    </button>
  );
}

function jobItem(job: ActionJob, now: number, onOpen: OnOpen): ReactElement {
  return item({
    id: job.id,
    look: job.state === 'failed' ? FAILED_LOOK : ACTION_LOOK,
    title: actionName(job.pack, job.action),
    hosts: job.hosts,
    who: `${PACK_NAMES[job.pack]} by ${job.by}`,
    ts: job.started,
    now,
    // A long reason is cut before the result, which opens a dialog.
    children: (
      <span className="flex text-xs text-(--color-text-secondary)">
        {job.reason !== '' && (
          <>
            <span className="min-w-0 truncate" title={job.reason}>
              {job.reason.replace(/\.$/, '')}
            </span>
            <span className="shrink-0 whitespace-pre">. </span>
          </>
        )}
        <span className="shrink-0">
          <Result job={job} onOpen={onOpen} />
        </span>
      </span>
    ),
  });
}

/** What happened on the cluster, as given: the events of the packs, and their jobs. */
export function Feed({
  rows,
  now,
  label,
  onOpen,
}: {
  rows: readonly Happened[];
  now: number;
  label: string;
  onOpen: OnOpen;
}) {
  return (
    <ActivityFeed size="sm" aria-label={label}>
      {rows.map((row) =>
        row.kind === 'job' ? jobItem(row.job, now, onOpen) : eventItem(row.event, now)
      )}
    </ActivityFeed>
  );
}
