import { AppearanceSection } from './AppearanceSection';
import { useOwnStyleDraft } from '../profile/useOwnStyleDraft';
import { KeyboardSection } from './KeyboardSection';
import { LeaveGuard } from './LeaveGuard';
import { NodeMapStyleSection } from './NodeMapStyleSection';
import { NotificationsSection } from './NotificationsSection';
import { OLD_TABS } from './oldTabs';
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
  const own = useOwnStyleDraft();
  return (
    <SettingsLayout sections={SECTIONS.list}>
      <TimeSection {...SECTIONS.of('time')} />
      <NotificationsSection {...SECTIONS.of('notifications')} />
      <KeyboardSection {...SECTIONS.of('keyboard')} />
      <SavedFiltersSection {...SECTIONS.of('saved-filters')} />
      <NodeMapStyleSection {...SECTIONS.of('node-map-style')} own={own} />
      <AppearanceSection {...SECTIONS.of('appearance')} />
      <LeaveGuard
        dirty={own.dirty}
        onDiscard={own.discard}
        tabs={OLD_TABS}
        within={['preferences']}
      />
    </SettingsLayout>
  );
}
