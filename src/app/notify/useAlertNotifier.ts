import { useEffect, useEffectEvent, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { Alert, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { usePreferences } from '../preferencesContext';
import { describeBurst, notifiable, notifiedKey } from './burst';
import { loadNotified, rememberNotified } from './memory';
import { playAlertSound, unlockSound } from './sound';

/** A burst gathers alerts for this long, from its first one; then one notification goes out. */
const WINDOW_MS = 10_000;

const selectAlerts = (s: Snapshot) => s.alerts;
const selectHosts = (s: Snapshot) => s.hosts;

type NotificationSupport = 'granted' | 'denied' | 'default' | 'needs-https' | 'unsupported';

/** What the browser lets the page do with system notifications. */
export function notificationSupport(): NotificationSupport {
  // Checked first: some browsers hide the API outside a secure context, and HTTPS is the fix.
  if (!window.isSecureContext) return 'needs-https';
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

function showNotification(title: string, body: string, tag: string, onClick: () => void) {
  let notification: Notification;
  try {
    notification = new Notification(title, { body, tag });
  } catch {
    // Chrome on Android grants the permission but builds notifications only from a service worker,
    // which this UI does not have. The sound and the toast still say it.
    return;
  }
  notification.onclick = () => {
    window.focus();
    onClick();
    notification.close();
  };
}

/**
 * Tells of new firing alerts, at or above the chosen severity: a system notification while the tab
 * is hidden (a visible tab has the toast), and a sound in both cases. With grouping on, the first
 * new alert opens a fixed window and the alerts of the window go out as one burst when it closes.
 * Nothing runs while both switches are off.
 */
export function useAlertNotifier(): void {
  const { browser, sound, from, group } = usePreferences().preferences.notifications;
  const enabled = browser || sound;
  const alerts = useSnapshot(selectAlerts);
  const hosts = useSnapshot(selectHosts);
  const navigate = useNavigate();

  // The keys of the firing alerts already looked at: notified, below the threshold, or firing when
  // notifying started (at mount, or when a switch turned on). null while both switches are off.
  const seen = useRef<Set<string> | null>(null);
  // The open window: the alerts it gathered, and the timer that closes it.
  const gathered = useRef<Alert[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Reads the switches, the hosts and the tab's visibility when the burst goes out, not when its
  // window opened.
  const send = useEffectEvent((bursts: Alert[][]) => {
    // Remembered whatever the visibility: a burst heard in a visible tab counts as notified.
    rememberNotified(bursts.flat().map(notifiedKey), Date.now());
    const byName = new Map(hosts.map((h) => [h.name, h]));
    for (const burst of bursts) {
      const { title, body, tag, worst } = describeBurst(burst, byName);
      if (sound) playAlertSound(worst);
      if (browser && document.visibilityState === 'hidden' && notificationSupport() === 'granted') {
        showNotification(title, body, tag, () => void navigate('/alerts'));
      }
    }
  });

  // Both switches off, or the shell gone: the open window is dropped, and the next start seeds
  // afresh.
  useEffect(() => {
    if (!enabled) return;
    return () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      gathered.current = [];
      seen.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const firing = alerts.filter((a) => a.state === 'firing');
    if (seen.current === null) {
      seen.current = new Set(firing.map(notifiedKey));
      return;
    }
    const known = seen.current;
    const fresh = firing.filter((a) => !known.has(notifiedKey(a)));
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
      const burst = gathered.current;
      gathered.current = [];
      timer.current = undefined;
      send([burst]);
    }, WINDOW_MS);
  }, [alerts, enabled, from, group]);

  // After a reload the browser lets the sound start only in a gesture: the first click on the page
  // starts it.
  useEffect(() => {
    if (!sound) return;
    const unlock = () => unlockSound();
    document.addEventListener('pointerdown', unlock, { capture: true, once: true });
    return () => document.removeEventListener('pointerdown', unlock, { capture: true });
  }, [sound]);
}
