import { Button, FormRow, HelpOverlay, Toggle } from '@sckyzo/cosmos-react';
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
      id="keyboard"
      title="Keyboard"
      description="Ctrl + K for the command palette and the presenter keys always work."
    >
      <FormRow
        label="Single-key shortcuts"
        description="Off turns every one-key shortcut off, for the keyboard and for speech input"
      >
        <Toggle
          checked={preferences.keyboard.single}
          onChange={(single) => setPreference('keyboard', (current) => ({ ...current, single }))}
        />
      </FormRow>
      <ul className="py-3">
        {SHORT_LIST.map(({ keys, label }) => (
          <HelpOverlay.Shortcut key={label} keys={keys} description={label} />
        ))}
      </ul>
      <FormRow label="All shortcuts" description="The full list for your role">
        <Button variant="secondary" onClick={() => setHelp(true)}>
          Show all
        </Button>
      </FormRow>
      <ShortcutsHelp open={help} onOpenChange={setHelp} />
    </SettingsSection>
  );
}
