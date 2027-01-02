import { NotificationsPanel, toast } from '@sckyzo/cosmos-react';
import { LoaderCircle } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ActionJob, Notification, Snapshot } from '../data/model';
import type { RunningAction } from '../data/runningActions';
import { useBatches } from '../components/actions/useBatches';
import { BellNews } from '../components/news/BellNews';
import { useNews } from '../components/news/useNews';
import { JobId } from '../components/JobId';
import { JobResultDialog } from '../components/JobResultDialog';
import { forViewer } from '../data/feed';
import { noDataText } from '../data/noData';
import { shortSets } from '../data/nodeset';
import { useSnapshot } from '../data/source';
import { useSharedNow } from '../pages/overview/nowData';
import { focusIfLost } from './focus';
import { useRun } from './directorContext';
import { useRole } from './role';
import { RunningLines } from './RunningLines';
import { formatClock, useTimeZone, zoneSuffix } from './time';
import { useRunningActions } from './useRunningActions';

const selectNotifications = (s: Snapshot) => s.notifications;
const selectAlertsRead = (s: Snapshot) => s.reads.alerts;
const selectNoJobs = ({ reads }: Snapshot) =>
  reads.operationJobs.asOf === null && reads.slurmJobs.asOf === null;

const INTENTS = { ok: 'success', warn: 'warning', err: 'danger', brand: 'info' } as const;

// Cosmos' 4 s are short to read a toast and reach its button. It waits while the pointer is on it, and
// three show at once at most: the bell keeps the others.
const TOAST_MS = 10_000;

// The Director's reset and its step back start a new feed, which numbers its notifications from 1
// again: the time of the snapshot tells the ones of the old feed apart.
const keyOf = (n: Notification) => `${n.id}@${n.ts}`;

/** A result that is open, and the action when it was opened as it ran. */
interface Shown {
  job: ActionJob;
  running?: RunningAction;
  fromBell: boolean;
}

/** What the button of a toast says. */
function labelOf({ job, service, count }: Notification): string {
  if (job !== null) return 'See result';
  if (service !== null) return 'See services';
  return count > 1 ? 'See alerts' : 'See alert';
}

/**
 * The bell and its panel. The count is what was not read since the panel last opened; opening the
 * panel reads everything (the rows opened with it still show as unread). Each notification is also
 * said once in a toast, the ones there at the start excepted. The ones a step back of the Director
 * replayed were said the first time: they are read, and have no toast. Nor has a job that ended well
 * while the toast of its power change counts the batches (`Batches.counts`), nor any job while the
 * result of its action is open (`Batches.isOpen`). The actions that run come first, and out of the
 * count (`RunningLines`). A line, like the button of a
 * toast, opens the alert, the Overview for a service, or the result of a finished job. `forViewer`
 * says what a viewer gets. When the reader chose the bell for it in Profile, what is new since the
 * visit is at the top, and in the count until it is marked as seen.
 */
export function Notifications() {
  const all = useSnapshot(selectNotifications);
  const { canRead } = useRole();
  const alertsRead = useSnapshot(selectAlertsRead);
  const noAlerts = alertsRead.asOf === null;
  const noJobs = useSnapshot(selectNoJobs);
  const timeZone = useTimeZone();
  const notifications = useMemo(
    () => (canRead ? all : all.map(forViewer).filter((n) => n !== null)),
    [all, canRead]
  );
  const navigate = useNavigate();
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  // The unread ones when the panel opened: what the open panel highlights.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const runningId = useId();
  const actions = useRunningActions();
  const runs = actions.filter((action) => !action.isOver);
  const [shown, setShown] = useState<Shown | null>(null);
  // The window follows an action that it was opened on, and keeps it as last seen once it has ended.
  const opened = shown?.running;
  const live = actions.find(
    ({ id, jobs }) => id === opened?.id || jobs.some((job) => job.id === opened?.jobs[0]!.id)
  );
  if (shown !== null && live !== undefined && live !== shown.running) {
    setShown({ ...shown, running: live });
  }
  if (shown !== null && !canRead) setShown(null);
  const follow = useCallback(
    ({ job, href }: Notification, fromBell: boolean) => {
      if (job !== null) setShown({ job, fromBell });
      else if (href !== null) void navigate(href);
    },
    [navigate]
  );
  const news = useNews('bell', useSharedNow());
  const { counts, isOpen } = useBatches();
  const run = useRun();
  const [readRun, setReadRun] = useState(run);
  if (readRun !== run) {
    setReadRun(run);
    setRead(new Set(all.map(keyOf)));
    // The job may not have ended yet, or may never have been, in the run that starts.
    setShown(null);
  }
  // What was said, or was there at the start: of the whole feed, so that a role that reads less of it
  // for a while forgets nothing.
  const toasted = useRef<{ run: number; keys: Set<string> } | null>(null);
  const toasts = useRef<(string | number)[]>([]);

  useEffect(() => {
    const before = toasted.current;
    const keys = all.map(keyOf);
    if (before === null || before.run !== run) {
      toasted.current = { run, keys: new Set(keys) };
      // The button of a toast of the last run would open what this one does not have.
      for (const id of toasts.current) toast.dismiss(id);
      toasts.current = [];
      return;
    }
    const said = before.keys;
    // Oldest first, so the toasts come in the order things happened.
    for (const n of [...notifications].reverse()) {
      if (said.has(keyOf(n))) continue;
      said.add(keyOf(n));
      if (n.job !== null && (isOpen(n.job.id) || (n.tone === 'ok' && counts(n.job.id)))) continue;
      const show = { ok: toast.success, warn: toast.warning, err: toast.error, brand: toast.info }[
        n.tone
      ];
      // Cut here only: the bell has the whole set, all the nodes that failed included.
      const body = shortSets(n.body);
      const id = show(n.title, {
        description:
          n.job === null ? (
            body
          ) : (
            <>
              {body}, job <JobId id={n.job.id} />
            </>
          ),
        duration: TOAST_MS,
        // Nothing to open for BBUI itself.
        action:
          n.kind === 'bbui'
            ? undefined
            : {
                label: labelOf(n),
                onClick: (event) => {
                  // The toast gives the focus back to what had it when its button loses it: here, before the
                  // detail or the result opens, or it would take the focus out of it.
                  event.currentTarget.blur();
                  // Nothing had it, and nothing takes it when the list, or the Overview, is the page already.
                  if (n.count > 1 || n.service !== null) focusIfLost();
                  follow(n, false);
                },
              },
      });
      // Three show at once at most.
      toasts.current = [...toasts.current, id].slice(-3);
    }
    // The feed is bounded, and so is what is kept of it.
    toasted.current = { run, keys: new Set(keys.filter((key) => said.has(key))) };
  }, [all, notifications, run, follow, counts, isOpen]);

  const unread = notifications.filter((n) => !read.has(keyOf(n)));
  const markRead = () => setRead(new Set(notifications.map(keyOf)));

  return (
    <>
      <NotificationsPanel
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setFresh(new Set(unread.map(keyOf)));
            markRead();
          }
        }}
      >
        <span className="relative inline-flex">
          <NotificationsPanel.Trigger
            ref={trigger}
            count={(open ? 0 : unread.length) + (news?.total ?? 0)}
            // Not for the news, which may wait there all day.
            ping={!open && unread.length > 0}
            aria-describedby={runs.length > 0 ? runningId : undefined}
          />
          {/* Open, its lines say it. */}
          {runs.length > 0 && !open && (
            <LoaderCircle
              aria-hidden="true"
              className="pointer-events-none absolute right-[3px] bottom-[3px] size-3.5 animate-spin rounded-full bg-white p-px text-blue-600 motion-reduce:animate-none dark:bg-gray-900 dark:text-blue-400"
            />
          )}
          {runs.length > 0 && (
            <span id={runningId} className="sr-only">
              {runs.length === 1 ? '1 action running' : `${runs.length} actions running`}
            </span>
          )}
        </span>
        <NotificationsPanel.Content>
          <NotificationsPanel.Header
            title="Notifications"
            onMarkAllRead={() => setFresh(new Set())}
          />
          <NotificationsPanel.List
            maxHeight={news === null ? undefined : 'max-h-[min(38rem,calc(100dvh-9rem))]'}
          >
            <BellNews news={news} close={() => setOpen(false)} />
            <RunningLines
              actions={runs}
              onOpen={(running) => setShown({ job: running.jobs[0]!, running, fromBell: true })}
            />
            {notifications.length === 0 && runs.length > 0 ? null : notifications.length === 0 ? (
              // Before the first answer of Alertmanager, an empty bell must not read as "all is well".
              <NotificationsPanel.Empty
                title={noAlerts ? 'No data yet' : 'No notification'}
                subtitle={
                  noAlerts
                    ? noDataText({ read: alertsRead, source: 'Alertmanager' })
                    : noJobs || !canRead
                      ? 'Alerts and services that stop answering show up here.'
                      : 'Alerts, finished jobs and services that stop answering show up here.'
                }
              />
            ) : (
              notifications.map((n) => (
                <NotificationsPanel.Item
                  key={n.id}
                  intent={INTENTS[n.tone]}
                  title={n.title}
                  subtitle={n.body}
                  caption={n.job === null ? undefined : `Job ${n.job.id}`}
                  time={`${formatClock(n.ts, timeZone)}${zoneSuffix(timeZone)}`}
                  unread={fresh.has(keyOf(n))}
                  // BBUI itself has nothing to open.
                  interactive={n.job !== null || n.href !== null}
                  onClick={() => follow(n, true)}
                />
              ))
            )}
          </NotificationsPanel.List>
        </NotificationsPanel.Content>
      </NotificationsPanel>
      {shown !== null && canRead && (
        <JobResultDialog
          key={shown.job.id}
          job={shown.job}
          running={shown.running}
          isSending={live?.isOver === false}
          returnFocus={shown.fromBell ? trigger : undefined}
          onClose={() => setShown(null)}
        />
      )}
    </>
  );
}
