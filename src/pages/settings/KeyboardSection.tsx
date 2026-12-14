import { Button, HelpOverlay, Toggle } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { ShortcutsHelp } from '../../app/ShortcutsHelp';
import { SHORTCUT_GROUPS } from '../../app/shortcuts';
import { SettingsSection } from './SettingsSection';

// The few a user meets first (marked `short` in the list); the help lists the rest.
const SHORT_LIST = SHORTCUT_GROUPS.flatMap((group) => group.items.filter((item) => item.short));

export function KeyboardSection() {
  const { preferences, setPreference } = usePreferences();
  const [help, setHelp] = useState(false);
  return (
    <SettingsSection
      title="Keyboard"
      hint="Ctrl + K for the command palette and the presenter keys always work."
    >
      <div className="flex flex-col gap-4">
        <Toggle
          label="Single-key shortcuts"
          description="Off turns every one-key shortcut off, for the keyboard and for speech input"
          checked={preferences.keyboard.single}
          onChange={(single) => setPreference('keyboard', (current) => ({ ...current, single }))}
        />
        <ul>
          {SHORT_LIST.map(({ keys, label }) => (
            <HelpOverlay.Shortcut key={label} keys={keys} description={label} />
          ))}
        </ul>
        <div>
          <Button variant="secondary" onClick={() => setHelp(true)}>
            Show all
          </Button>
        </div>
      </div>
      <ShortcutsHelp open={help} onOpenChange={setHelp} />
    </SettingsSection>
  );
}
