import { Button, FormRow, Modal, toast } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { CHOICE_KEYS } from '../../app/keptChoice';
import { NOTIFIED_KEY } from '../../app/notify/memory';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { usePreferences } from '../../app/preferencesContext';
import { SettingsSection } from '../settings/SettingsSection';

// What the UI wrote for itself and can rebuild. The site config is not here.
const CLEARED_KEYS = [NOTIFIED_KEY, ...CHOICE_KEYS];

/**
 * Starting over, in two steps that each ask first: the preferences back to their defaults, and the
 * small records the UI keeps for itself removed. The saved filters and the photo are kept by the
 * first; the site config by the second.
 */
export function BrowserDataTab({ onReset }: { onReset: () => void }) {
  const { setPreference, setAppearance } = usePreferences();
  const [asking, setAsking] = useState<'reset' | 'clear' | null>(null);
  const close = () => setAsking(null);

  const reset = () => {
    setPreference('times', DEFAULT_PREFERENCES.times);
    setPreference('notifications', DEFAULT_PREFERENCES.notifications);
    setPreference('keyboard', DEFAULT_PREFERENCES.keyboard);
    setPreference('charts', DEFAULT_PREFERENCES.charts);
    setPreference('whatHappened', DEFAULT_PREFERENCES.whatHappened);
    setPreference('news', DEFAULT_PREFERENCES.news);
    setPreference('nodeMapStyle', DEFAULT_PREFERENCES.nodeMapStyle);
    setAppearance(DEFAULT_APPEARANCE);
    onReset();
    close();
    toast.success('Preferences back to their defaults');
  };

  const clear = () => {
    close();
    try {
      for (const key of CLEARED_KEYS) localStorage.removeItem(key);
    } catch {
      toast.error('The browser data could not be cleared');
      return;
    }
    toast.success('Browser data cleared');
  };

  return (
    <SettingsSection
      id="browser-data"
      title="Browser data"
      description="What this browser keeps for you, and how to start over"
    >
      <FormRow
        label="Preferences"
        description="Times, notifications, keyboard, charts, what the Overview lists, where the news shows, appearance and node map style go back to their defaults. Saved filters and your photo stay."
      >
        <Button variant="secondary" icon={ACTION_ICONS.reset} onClick={() => setAsking('reset')}>
          Reset my preferences
        </Button>
      </FormRow>
      <FormRow
        label="Stored records"
        description="Forgets the alerts already notified and the views chosen for the maps and the lists. The site config stays."
      >
        <Button variant="secondary" icon={ACTION_ICONS.remove} onClick={() => setAsking('clear')}>
          Clear browser data
        </Button>
      </FormRow>
      <Modal.Alert
        open={asking === 'reset'}
        intent="danger"
        title="Reset your preferences?"
        message="They go back to their defaults at once. Your saved filters and your photo stay."
        cancelLabel="Cancel"
        labels={{ confirm: 'Reset' }}
        onClose={close}
        onConfirm={reset}
      />
      <Modal.Alert
        open={asking === 'clear'}
        intent="danger"
        title="Clear the browser data?"
        message="Forgets which alerts were already notified and the views chosen for the maps and the lists. The site config stays."
        cancelLabel="Cancel"
        labels={{ confirm: 'Clear' }}
        onClose={close}
        onConfirm={clear}
      />
    </SettingsSection>
  );
}
