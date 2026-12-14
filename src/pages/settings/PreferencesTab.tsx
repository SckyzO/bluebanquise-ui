import { StickyScrollNav } from '@sckyzo/cosmos-react';
import { AppearanceSection } from './AppearanceSection';
import { KeyboardSection } from './KeyboardSection';
import { NotificationsSection } from './NotificationsSection';
import { SavedFiltersSection } from './SavedFiltersSection';
import { TimeSection } from './TimeSection';

// The ids are the ones the sections give themselves.
const SECTIONS = [
  { id: 'time', label: 'Time' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'saved-filters', label: 'Saved filters' },
  { id: 'appearance', label: 'Appearance' },
];

export function PreferencesTab() {
  return (
    <>
      <StickyScrollNav sections={SECTIONS} />
      <TimeSection />
      <NotificationsSection />
      <KeyboardSection />
      <SavedFiltersSection />
      <AppearanceSection />
    </>
  );
}
