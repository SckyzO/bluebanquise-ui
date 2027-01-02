import { Button, FormRow, SegmentedControl, Toggle } from '@sckyzo/cosmos-react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import type { NotifyFrom } from '../../app/notify/burst';
import { playAlertSound, soundState, subscribeSound, unlockSound } from '../../app/notify/sound';
import { notificationSupport, showNotification } from '../../app/notify/useAlertNotifier';
import { usePreferences } from '../../app/preferencesContext';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

const FROM: { value: NotifyFrom; label: string }[] = [
  { value: 'critical', label: 'Critical' },
  { value: 'warning', label: 'Warning and up' },
];

const BROWSER_ROW = {
  granted: 'Allowed',
  default: 'The browser asks when you turn this on',
  denied: 'Blocked by the browser: allow notifications for this site in its settings',
  'needs-https': 'Needs HTTPS: browsers allow notifications only on secure pages',
  unsupported: 'Not supported by this browser',
} as const;

export function NotificationsSection(identity: SectionIdentity) {
  const { preferences, setPreference } = usePreferences();
  const notifications = preferences.notifications;
  // The updater form: it patches what is saved when it runs, not what this render held.
  const change = (patch: Partial<typeof notifications>) =>
    setPreference('notifications', (current) => ({ ...current, ...patch }));

  // Read again after the browser answers: nothing else re-renders the page then.
  const [support, setSupport] = useState(notificationSupport);
  const sound = useSyncExternalStore(subscribeSound, soundState);

  const turnBrowser = (on: boolean) => {
    if (!on) return change({ browser: false });
    if (support === 'granted') return change({ browser: true });
    if (support !== 'default') return;
    // Called in the click itself: the browser refuses a request made later.
    void Notification.requestPermission().then((answer) => {
      setSupport(notificationSupport());
      if (answer === 'granted') change({ browser: true });
    });
  };

  const turnSound = (on: boolean) => {
    // Creates or resumes the audio context in the click: one made later stays suspended.
    if (on) void unlockSound();
    change({ sound: on });
  };

  // A tag of its own each time: with a fixed one, the second test would replace the first.
  const tests = useRef(0);
  const sendTest = () => {
    // Firefox and Safari start the audio a moment after the click: the sound waits for it. The
    // notification does not, and goes out in the click.
    void unlockSound().then(() => playAlertSound('critical'));
    if (notificationSupport() === 'granted') {
      showNotification(
        'Test notification',
        'This is how new alerts will show up.',
        `bbui-test-${Date.now()}-${tests.current++}`,
        () => {}
      );
      // A browser that cannot build one is now unsupported: say so in the row.
      setSupport(notificationSupport());
    }
  };

  const soundRow =
    sound === 'unsupported'
      ? 'Not supported by this browser'
      : notifications.sound && sound === 'suspended'
        ? 'Sound starts after your first click on the page'
        : 'Two short tones for a critical alert, one for a warning';

  return (
    <SettingsSection
      {...identity}
      description="For new firing alerts. Both are off until you turn them on."
      action={
        <Button variant="secondary" icon={ACTION_ICONS.sendTest} onClick={sendTest}>
          Send a test
        </Button>
      }
    >
      <FormRow label="Browser notifications" description={BROWSER_ROW[support]}>
        <Toggle
          checked={notifications.browser}
          // Disabled only where no click can change anything. A blocked browser stays focusable, so the
          // switch the keyboard focus is on does not vanish when the answer is Block.
          disabled={
            !notifications.browser && (support === 'needs-https' || support === 'unsupported')
          }
          onChange={turnBrowser}
        />
      </FormRow>
      <FormRow label="Sound" description={soundRow}>
        <Toggle
          checked={notifications.sound}
          disabled={sound === 'unsupported' && !notifications.sound}
          onChange={turnSound}
        />
      </FormRow>
      <FormRow label="From">
        <SegmentedControl
          options={FROM}
          value={notifications.from}
          onChange={(from) => change({ from })}
        />
      </FormRow>
      <FormRow
        label="Group bursts"
        description="One notification and one sound for the alerts of 10 seconds"
      >
        <Toggle checked={notifications.group} onChange={(group) => change({ group })} />
      </FormRow>
    </SettingsSection>
  );
}
