import { AppearanceSettings, SegmentedControl } from '@sckyzo/cosmos-react';
import { THEMES } from '../../app/themes';
import { usePreferences } from '../../app/preferencesContext';
import type { TimeZonePref } from '../../app/preferences';
import { ChartsSection } from './ChartsSection';
import { KeyboardSection } from './KeyboardSection';
import { NotificationsSection } from './NotificationsSection';
import { SavedFiltersSection } from './SavedFiltersSection';
import { SettingsSection } from './SettingsSection';

const ZONES: { value: TimeZonePref; label: string }[] = [
  { value: 'local', label: 'Local' },
  { value: 'utc', label: 'UTC' },
];

export function PreferencesTab() {
  const { preferences, setPreference, appearance, setAppearance } = usePreferences();
  // The Customizer of the top bar edits the same `appearance`.
  const change = (patch: Partial<typeof appearance>) => setAppearance({ ...appearance, ...patch });
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <SettingsSection
        title="Appearance"
        hint="Theme, colour, font, size, density and motion. Customize in the top bar also sets the layout."
      >
        <AppearanceSettings
          theme={appearance.theme}
          accent={appearance.accent}
          themes={THEMES}
          themeColumns={2}
          font={appearance.font}
          textSize={appearance.textSize}
          density={appearance.density}
          motion={appearance.motion}
          onThemeChange={(theme) => change({ theme })}
          onAccentChange={(accent) => change({ accent })}
          onFontChange={(font) => change({ font })}
          onTextSizeChange={(textSize) => change({ textSize })}
          onDensityChange={(density) => change({ density })}
          onMotionChange={(motion) => change({ motion })}
        />
      </SettingsSection>
      <SettingsSection title="Times" hint="Dates and times in the bell, the logs and the charts">
        <SegmentedControl
          aria-label="Times"
          options={ZONES}
          value={preferences.times}
          onChange={(times) => setPreference('times', times)}
        />
      </SettingsSection>
      <ChartsSection />
      <NotificationsSection />
      <KeyboardSection />
      <SavedFiltersSection />
    </div>
  );
}
