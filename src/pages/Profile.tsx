import { PageContainer, PageHeader, Tabs } from '@sckyzo/cosmos-react';
import {
  Bookmark,
  HardDrive,
  LayoutGrid,
  Palette,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import type { ElementType } from 'react';
import { AccountTab } from './profile/AccountTab';
import { AppearanceTab } from './profile/AppearanceTab';
import { BrowserDataTab } from './profile/BrowserDataTab';
import { useOwnStyleDraft } from './profile/useOwnStyleDraft';
import { PROFILE_TABS, type ProfileTab } from './profile/profileTabs';
import { KeyboardSection } from './settings/KeyboardSection';
import { LeaveGuard } from './settings/LeaveGuard';
import { NodeMapStyleSection } from './settings/NodeMapStyleSection';
import { NotificationsSection } from './settings/NotificationsSection';
import { SavedFiltersSection } from './settings/SavedFiltersSection';
import { TimeSection } from './settings/TimeSection';
import { useTabParam } from './tabParam';

const TABS: Record<ProfileTab, { label: string; icon: ElementType }> = {
  account: { label: 'Account', icon: UserRound },
  appearance: { label: 'Appearance', icon: Palette },
  preferences: { label: 'Preferences', icon: SlidersHorizontal },
  'node-map': { label: 'Node map', icon: LayoutGrid },
  'saved-filters': { label: 'Saved filters', icon: Bookmark },
  'browser-data': { label: 'Browser data', icon: HardDrive },
};

export function Profile() {
  const [tab, setTab] = useTabParam(PROFILE_TABS);
  // The draft lives here, above the tabs, so that a tab switch keeps it.
  const own = useOwnStyleDraft();
  return (
    // The Shell already pads the page, and Cosmos PageContainer has no flush option: below `lg`
    // this one drops its own padding (important, since its classes are joined without merging),
    // and from `lg` it keeps its `lg:p-8`, as the approved layout has it.
    <PageContainer className="max-lg:p-0!">
      <div>
        <PageHeader
          as="h1"
          title="Profile"
          description="Your account and your preferences, saved in this browser. They apply at once."
        />
        <div className="mt-4" />
        <Tabs variant="underline" value={tab} onChange={(next) => setTab(PROFILE_TABS.of(next))}>
          <Tabs.List>
            {PROFILE_TABS.keys.map((key) => (
              <Tabs.Trigger
                key={key}
                value={key}
                icon={TABS[key].icon}
                dirty={key === 'node-map' && own.dirty}
              >
                {TABS[key].label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <div className="pt-6">
            <Tabs.Panel value="account">
              <AccountTab />
            </Tabs.Panel>
            <Tabs.Panel value="appearance">
              <AppearanceTab />
            </Tabs.Panel>
            <Tabs.Panel value="preferences" className="flex flex-col gap-6">
              <TimeSection id="time" title="Time" />
              <NotificationsSection id="notifications" title="Notifications" />
              <KeyboardSection id="keyboard" title="Keyboard" />
            </Tabs.Panel>
            <Tabs.Panel value="node-map">
              <NodeMapStyleSection id="node-map-style" title="Node map style" own={own} />
            </Tabs.Panel>
            <Tabs.Panel value="saved-filters">
              <SavedFiltersSection id="saved-filters" title="Saved filters" />
            </Tabs.Panel>
            <Tabs.Panel value="browser-data">
              <BrowserDataTab onReset={own.discard} />
            </Tabs.Panel>
          </div>
        </Tabs>
      </div>
      <LeaveGuard dirty={own.dirty} onDiscard={own.discard} tabs={PROFILE_TABS} />
    </PageContainer>
  );
}
