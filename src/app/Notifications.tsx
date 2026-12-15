import { NotificationsPanel, toast } from '@sckyzo/cosmos-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Notification, Snapshot } from '../data/model';
import { JobId } from '../components/JobId';
import { useSnapshot } from '../data/source';
import { useRole } from './role';
import { formatClock, useTimeZone, zoneSuffix } from './time';

const selectNotifications = (s: Snapshot) => s.notifications;

const INTENTS = { ok: 'success', warn: 'warning', err: 'danger', brand: 'info' } as const;

// A reset starts a new feed, which numbers its notifications from 1 again: the time of the
// snapshot tells the ones of the old feed apart.
const keyOf = (n: Notification) => `${n.id}@${n.ts}`;

/**
 * The bell and its panel. The count is what was not read since the panel last opened; opening the
 * panel reads everything (the rows opened with it still show as unread). Each notification is also
 * said once in a toast, the ones there at the start excepted. A viewer gets the alerts only: the
 * result of a pack job is not part of the summaries.
 */
export function Notifications() {
  const all = useSnapshot(selectNotifications);
  const { canAct } = useRole();
  const timeZone = useTimeZone();
  const notifications = useMemo(
    () => (canAct ? all : all.filter((n) => n.kind === 'alert')),
    [all, canAct]
  );
  const navigate = useNavigate();
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  // The unread ones when the panel opened: what the open panel highlights.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const toasted = useRef<Set<string> | null>(null);

  useEffect(() => {
    const seen = toasted.current;
    toasted.current = new Set(notifications.map(keyOf));
    if (seen === null) return;
    // Oldest first, so the toasts come in the order things happened.
    for (const n of [...notifications].reverse()) {
      if (seen.has(keyOf(n))) continue;
      const show = { ok: toast.success, warn: toast.warning, err: toast.error, brand: toast.info }[
        n.tone
      ];
      show(n.title, {
        description:
          n.job === null ? (
            n.body
          ) : (
            <>
              {n.body}, job <JobId id={n.job} />
            </>
          ),
      });
    }
  }, [notifications]);

  const unread = notifications.filter((n) => !read.has(keyOf(n)));
  const markRead = () => setRead(new Set(notifications.map(keyOf)));

  return (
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
      <NotificationsPanel.Trigger count={open ? 0 : unread.length} />
      <NotificationsPanel.Content>
        <NotificationsPanel.Header
          title="Notifications"
          onMarkAllRead={() => setFresh(new Set())}
        />
        <NotificationsPanel.List>
          {notifications.length === 0 ? (
            <NotificationsPanel.Empty
              title="No notification"
              subtitle="Alerts and finished jobs show up here."
            />
          ) : (
            notifications.map((n) => (
              <NotificationsPanel.Item
                key={n.id}
                intent={INTENTS[n.tone]}
                title={n.title}
                subtitle={n.body}
                caption={n.job === null ? undefined : `Job ${n.job}`}
                time={`${formatClock(n.ts, timeZone)}${zoneSuffix(timeZone)}`}
                unread={fresh.has(keyOf(n))}
                onClick={n.href === null ? undefined : () => void navigate(n.href!)}
              />
            ))
          )}
        </NotificationsPanel.List>
      </NotificationsPanel.Content>
    </NotificationsPanel>
  );
}
