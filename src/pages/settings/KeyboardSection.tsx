import { Button, Kbd, Toggle } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { ShortcutsHelp } from '../../app/ShortcutsHelp';
import { SettingsSection } from './SettingsSection';

// The few a user meets first; the dialog lists the rest.
const SHORT_LIST: { keys: string[]; label: string }[] = [
  { keys: ['?'], label: 'Show the keyboard shortcuts' },
  { keys: ['/'], label: 'Filter this page' },
  { keys: ['g', 'a'], label: 'Go to Alerts' },
];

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
        <ul className="flex flex-col gap-2">
          {SHORT_LIST.map(({ keys, label }) => (
            <li key={label} className="flex items-center justify-between gap-4 text-sm">
              <span>{label}</span>
              <span className="flex items-center gap-1">
                {keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
            </li>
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
