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
    <PageContainer>
      <div className="flex flex-col gap-6">
        <PageHeader
          as="h1"
          title="Profile"
          description="Your account and your preferences, saved in this browser. They apply at once."
        />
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
          <Tabs.Panel value="account" className="pt-6">
            <AccountTab />
          </Tabs.Panel>
          <Tabs.Panel value="appearance" className="pt-6">
            <AppearanceTab />
          </Tabs.Panel>
          <Tabs.Panel value="preferences" className="flex flex-col gap-6 pt-6">
            <TimeSection id="time" title="Time" />
            <NotificationsSection id="notifications" title="Notifications" />
            <KeyboardSection id="keyboard" title="Keyboard" />
          </Tabs.Panel>
          <Tabs.Panel value="node-map" className="pt-6">
            <NodeMapStyleSection id="node-map-style" title="Node map style" own={own} />
          </Tabs.Panel>
          <Tabs.Panel value="saved-filters" className="pt-6">
            <SavedFiltersSection id="saved-filters" title="Saved filters" />
          </Tabs.Panel>
          <Tabs.Panel value="browser-data" className="pt-6">
            <BrowserDataTab onReset={own.discard} />
          </Tabs.Panel>
        </Tabs>
      </div>
      <LeaveGuard dirty={own.dirty} onDiscard={own.discard} tabs={PROFILE_TABS} />
    </PageContainer>
  );
}
