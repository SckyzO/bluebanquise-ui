import { FormRow, SegmentedControl, Select } from '@sckyzo/cosmos-react';
import type { TimeZonePref } from '../../app/preferences';
import { usePreferences } from '../../app/preferencesContext';
import { RANGES } from '../../app/timeRange';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

const ZONES: { value: TimeZonePref; label: string }[] = [
  { value: 'local', label: 'Local' },
  { value: 'utc', label: 'UTC' },
];

export function TimeSection(identity: SectionIdentity) {
  const { preferences, setPreference } = usePreferences();
  return (
    <SettingsSection
      {...identity}
      description="How times are shown, and the range charts open with"
    >
      <FormRow
        label="Show times in"
        description="Dates and times in the bell, the logs and the charts"
      >
        <SegmentedControl
          options={ZONES}
          value={preferences.times}
          onChange={(times) => setPreference('times', times)}
        />
      </FormRow>
      <FormRow
        label="Default chart range"
        description="The range Overview, Host and Logs open at, until you pick another in the session"
      >
        <Select
          fullWidth={false}
          options={RANGES}
          value={preferences.charts.defaultRange}
          onChange={(e) => setPreference('charts', { defaultRange: e.target.value })}
        />
      </FormRow>
    </SettingsSection>
  );
}
