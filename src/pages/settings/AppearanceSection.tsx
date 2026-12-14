import { Button, FormRow } from '@sckyzo/cosmos-react';
import { useCustomizer } from '../../app/customizerContext';
import { SettingsSection, type SectionIdentity } from './SettingsSection';

/** The appearance has one place to change it, the Customize drawer: this only leads there. */
export function AppearanceSection(identity: SectionIdentity) {
  const { openCustomizer } = useCustomizer();
  return (
    <SettingsSection {...identity}>
      <FormRow
        label="Customize"
        description="Theme, colors, font, density and layout are in Customize, in the top bar"
      >
        <Button variant="secondary" onClick={openCustomizer}>
          Open Customize
        </Button>
      </FormRow>
    </SettingsSection>
  );
}
