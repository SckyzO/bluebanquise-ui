import { ActionPanel, Button } from '@sckyzo/cosmos-react';
import { useCustomizer } from '../../app/customizerContext';
import { SettingsSection } from './SettingsSection';

/** The appearance has one place to change it, the Customize drawer: this only leads there. */
export function AppearanceSection() {
  const { openCustomizer } = useCustomizer();
  return (
    <SettingsSection id="appearance" title="Appearance">
      <ActionPanel
        layout="inline"
        title="Customize"
        description="Theme, colors, font, density and layout are in Customize, in the top bar."
        action={
          <Button variant="secondary" onClick={openCustomizer}>
            Open Customize
          </Button>
        }
      />
    </SettingsSection>
  );
}
