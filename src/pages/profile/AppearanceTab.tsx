import { AppearanceSettings, Button, FormRow } from '@sckyzo/cosmos-react';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { useCustomizer } from '../../app/customizerContext';
import { usePreferences } from '../../app/preferencesContext';
import { THEMES } from '../../app/themes';
import { SettingsSection } from '../settings/SettingsSection';

/** The look of the UI, applied at once. Corners and the layout stay in the Customize drawer. */
export function AppearanceTab() {
  const { appearance, setAppearance } = usePreferences();
  const { openCustomizer } = useCustomizer();
  return (
    <SettingsSection
      id="appearance"
      title="Appearance"
      description="Theme, accent, font, density and text, for you only"
    >
      <AppearanceSettings
        themes={THEMES}
        systemSwitch
        systemThemes={appearance.systemThemes ?? DEFAULT_APPEARANCE.systemThemes}
        themeColumns={4}
        theme={appearance.theme}
        onThemeChange={(theme) => setAppearance({ ...appearance, theme })}
        accent={appearance.accent}
        onAccentChange={(accent) => setAppearance({ ...appearance, accent })}
        font={appearance.font}
        onFontChange={(font) => setAppearance({ ...appearance, font })}
        density={appearance.density}
        onDensityChange={(density) => setAppearance({ ...appearance, density })}
        textSize={appearance.textSize}
        onTextSizeChange={(textSize) => setAppearance({ ...appearance, textSize })}
        motion={appearance.motion}
        onMotionChange={(motion) => setAppearance({ ...appearance, motion })}
      />
      <FormRow label="More" description="Corners and the layout are in Customize">
        <Button variant="secondary" onClick={openCustomizer}>
          Open Customize
        </Button>
      </FormRow>
    </SettingsSection>
  );
}
