import { AppearanceSection } from './AppearanceSection';
import { KeyboardSection } from './KeyboardSection';
import { NodeMapStyleSection } from './NodeMapStyleSection';
import { NotificationsSection } from './NotificationsSection';
import { SavedFiltersSection } from './SavedFiltersSection';
import { SettingsLayout } from './SettingsLayout';
import { defineSections } from './sections';
import { TimeSection } from './TimeSection';

const SECTIONS = defineSections({
  time: 'Time',
  notifications: 'Notifications',
  keyboard: 'Keyboard',
  'saved-filters': 'Saved filters',
  'node-map-style': 'Node map style',
  appearance: 'Appearance',
});

export function PreferencesTab() {
  return (
    <SettingsLayout sections={SECTIONS.list}>
      <TimeSection {...SECTIONS.of('time')} />
      <NotificationsSection {...SECTIONS.of('notifications')} />
      <KeyboardSection {...SECTIONS.of('keyboard')} />
      <SavedFiltersSection {...SECTIONS.of('saved-filters')} />
      <NodeMapStyleSection {...SECTIONS.of('node-map-style')} />
      <AppearanceSection {...SECTIONS.of('appearance')} />
    </SettingsLayout>
  );
}
