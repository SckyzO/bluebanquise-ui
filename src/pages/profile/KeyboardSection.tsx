import { Button, FormRow, Toggle } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { ShortcutsHelp } from '../../app/ShortcutsHelp';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

export function KeyboardSection(identity: SectionIdentity) {
  const { preferences, setPreference } = usePreferences();
  const [help, setHelp] = useState(false);
  return (
    <SettingsSection
      {...identity}
      description="Ctrl + K for the command palette and the presenter keys always work"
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
      <FormRow label="All shortcuts" description="The full list for your role">
        <Button variant="secondary" onClick={() => setHelp(true)}>
          Show all
        </Button>
      </FormRow>
      <ShortcutsHelp open={help} onOpenChange={setHelp} />
    </SettingsSection>
  );
}
