import { useEffect, useEffectEvent, useRef } from 'react';
import { useNavigate } from 'react-router';
import { createLasting } from '../../data/lasting';
import type { Alert, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { useRun } from '../directorContext';
import { usePreferences } from '../preferencesContext';
import { describeBurst, notifiable, notifiedKey } from './burst';
import { loadNotified, rememberNotified } from './memory';
import { playAlertSound, unlockSoundOnGesture } from './sound';

/** A burst gathers alerts for this long, from its first one; then one notification goes out. */
const WINDOW_MS = 10_000;
// With grouping off, the sounds of one send come one after the other, this far apart (a sound lasts
// about 0.3 s). Sounds started together add up into one loud, clipped tone. A few are enough to say
// "several": past MAX_SOUNDS the rest are notified without a sound.
const SOUND_GAP_MS = 600;
const MAX_SOUNDS = 5;

const selectAlerts = (s: Snapshot) => s.alerts;
const selectAlertsAt = (s: Snapshot) => s.reads.alerts.asOf;
const selectRuleAlerts = (s: Snapshot) => s.ruleAlerts;
const selectPrometheusAt = (s: Snapshot) => s.reads.pending.asOf;
const selectHosts = (s: Snapshot) => s.hosts;

export type NotificationSupport = 'granted' | 'denied' | 'default' | 'needs-https' | 'unsupported';

// The Notification the browser refused to build from, if any: from then on it counts as
// unsupported, for as long as the page lives.
let refused: typeof Notification | undefined;

/** What the browser lets the page do with system notifications. */
export function notificationSupport(): NotificationSupport {
  // Checked first: some browsers hide the API outside a secure context, and HTTPS is the fix.
  if (!window.isSecureContext) return 'needs-https';
  if (typeof Notification === 'undefined' || Notification === refused) return 'unsupported';
  return Notification.permission;
}

/**
 * A system notification; true when it was shown. A browser that cannot build one (see below) gets
 * none and no error, and reads as unsupported from then on.
 */
export function showNotification(
  title: string,
  body: string,
  tag: string,
  onClick: () => void
): boolean {
  let notification: Notification;
  try {
    notification = new Notification(title, { body, tag });
  } catch {
    // Chrome on Android grants the permission but builds notifications only from a service worker,
    // which this UI does not have. The sound and the toast still say it.
    refused = Notification;
    return false;
  }
  notification.onclick = () => {
    window.focus();
    onClick();
    notification.close();
  };
  return true;
}

/**
 * Tells of new firing alerts, at or above the chosen severity: a system notification while the tab
 * is hidden (a visible tab has the toast), and a sound in both cases. With grouping on, the first
 * new alert opens a fixed window and the alerts of the window go out as one burst when it closes.
 * Nothing runs while both switches are off, nor before the alerts have answered. Their first answer,
 * like a new run of the demo (the Director's reset or step back), starts afresh: the alerts it
 * brings are not new ones. Nor are those of an Alertmanager that restarts (data/lasting.ts).
 */
export function useAlertNotifier(): void {
  const { browser, sound, from, group } = usePreferences().preferences.notifications;
  const enabled = browser || sound;
  const alerts = useSnapshot(selectAlerts);
  const alertsAt = useSnapshot(selectAlertsAt);
  const ruleAlerts = useSnapshot(selectRuleAlerts);
  const prometheusAt = useSnapshot(selectPrometheusAt);
  const hosts = useSnapshot(selectHosts);
  const navigate = useNavigate();
  const run = useRun();

  // The keys of the firing alerts already looked at: notified, below the threshold, or firing when
  // notifying started (at the first answer of the alerts, or when a switch turned on). null until
  // then, and while both switches are off.
  const seen = useRef<Set<string> | null>(null);
  // Follows the firing alerts over a restart of Alertmanager; it starts and ends with `seen`.
  const lasting = useRef<ReturnType<typeof createLasting> | null>(null);
  // The open window: the alerts it gathered, and the timer that closes it.
  const gathered = useRef<Alert[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The firing alerts of the latest snapshot, for the window that closes later.
  const firingKeys = useRef<Set<string>>(new Set());

  // Reads the switches, the hosts and the tab's visibility when the burst goes out, not when its
  // window opened.
  const send = useEffectEvent((bursts: Alert[][]) => {
    // Remembered whatever the visibility: a burst heard in a visible tab counts as notified.
    rememberNotified(bursts.flat().map(notifiedKey), Date.now());
    const byName = new Map(hosts.map((h) => [h.name, h]));
    bursts.forEach((burst, i) => {
      const { title, body, tag, worst, label } = describeBurst(burst, byName);
      if (sound && i < MAX_SOUNDS) playAlertSound(worst, (i * SOUND_GAP_MS) / 1000);
      if (browser && document.visibilityState === 'hidden' && notificationSupport() === 'granted') {
        // One alert opens its detail, with the related alerts; a burst that shares a label opens
        // the alerts of that label; any other, the list.
        const params =
          burst.length === 1
            ? { alert: burst[0]!.fp }
            : label === null
              ? {}
              : { [label.name]: label.value };
        const query = new URLSearchParams(params).toString();
        const to = query === '' ? '/alerts' : `/alerts?${query}`;
        showNotification(title, body, tag, () => void navigate(to));
      }
    });
  });

  // Both switches off, the shell gone or a new run of the demo: the open window is dropped, and the
  // next start seeds afresh.
  useEffect(() => {
    if (!enabled) return;
    return () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      gathered.current = [];
      seen.current = null;
      lasting.current = null;
    };
  }, [enabled, run]);

  useEffect(() => {
    if (!enabled || alertsAt === null) return;
    lasting.current ??= createLasting();
    const still = lasting.current({
      alerts,
      ruleAlerts,
      reads: { alerts: { asOf: alertsAt }, pending: { asOf: prometheusAt } },
    });
    const firing = still.alerts.filter((a) => a.state === 'firing');
    firingKeys.current = new Set(firing.map(notifiedKey));
    if (seen.current === null) {
      seen.current = new Set(firing.map(notifiedKey));
      return;
    }
    const known = seen.current;
    const fresh = firing.filter((a) => !known.has(notifiedKey(a)) && !still.old.has(a.fp));
    if (fresh.length === 0) return;
    for (const a of fresh) known.add(notifiedKey(a));
    // Read only when something is new: a reload, or another tab, may have told of it already.
    const notified = loadNotified(Date.now());
    const due = fresh.filter((a) => notifiable(a, from) && !notified.has(notifiedKey(a)));
    if (due.length === 0) return;

    if (!group) {
      send(due.map((a) => [a]));
      return;
    }
    // A fixed window: the alerts that come while it is open join it, and do not extend it.
    gathered.current.push(...due);
    timer.current ??= setTimeout(() => {
      const closed = gathered.current;
      gathered.current = [];
      timer.current = undefined;
      // An alert known to have resolved while the window was open is left out. Its key stays remembered,
      // and a window with nothing left sends nothing.
      const burst = closed.filter((a) => firingKeys.current.has(notifiedKey(a)));
      rememberNotified(closed.map(notifiedKey), Date.now());
      if (burst.length > 0) send([burst]);
    }, WINDOW_MS);
  }, [alerts, alertsAt, ruleAlerts, prometheusAt, enabled, run, from, group]);

  // After a reload the browser lets the sound start only in a gesture: a click, a touch or a key
  // anywhere on the page starts it.
  useEffect(() => {
    if (!sound) return;
    return unlockSoundOnGesture();
  }, [sound]);
}
