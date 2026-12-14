import { Select } from '@sckyzo/cosmos-react';
import { usePreferences } from '../../app/preferencesContext';
import { RANGES } from '../../app/timeRange';
import { SettingsSection } from './SettingsSection';

export function ChartsSection() {
  const { preferences, setPreference } = usePreferences();
  return (
    <SettingsSection
      title="Charts"
      hint="The range Overview, Host and Logs open at, until you pick another in the session"
    >
      <Select
        aria-label="Default range"
        fullWidth={false}
        options={RANGES}
        value={preferences.charts.defaultRange}
        onChange={(e) => setPreference('charts', { defaultRange: e.target.value })}
      />
    </SettingsSection>
  );
}
