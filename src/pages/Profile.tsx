import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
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
import { useOwnStyleSession } from './profile/useOwnStyleSession';
import { PROFILE_TABS, type ProfileTab } from './profile/profileTabs';
import { KeyboardSection } from './profile/KeyboardSection';
import { FormPage } from './settings/FormPage';
import { LeaveGuard } from './settings/LeaveGuard';
import { SaveBar } from './settings/SaveBar';
import { NewsSection } from './profile/NewsSection';
import { NodeMapStyleSection } from './profile/NodeMapStyleSection';
import { NotificationsSection } from './profile/NotificationsSection';
import { SavedFiltersSection } from './profile/SavedFiltersSection';
import { TimeSection } from './profile/TimeSection';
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
  const { page, panels, choices, lastUsed, used, reason, onSave, onDiscard } = useOwnStyleSession(
    own,
    tab,
    setTab
  );
  const wide = tab === 'node-map';
  return (
    <FormPage wide={wide}>
      <div ref={page}>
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
          <div
            ref={panels}
            className="pt-6"
            onFocus={(e) => used(e.target)}
            onClick={(e) => used(e.target)}
          >
            <Tabs.Panel value="account">
              <AccountTab />
            </Tabs.Panel>
            <Tabs.Panel value="appearance">
              <AppearanceTab />
            </Tabs.Panel>
            <Tabs.Panel value="preferences" className="flex flex-col gap-6">
              <NewsSection id="news" title="New since your visit" />
              <TimeSection id="time" title="Time" />
              <NotificationsSection id="notifications" title="Notifications" />
              <KeyboardSection id="keyboard" title="Keyboard" />
            </Tabs.Panel>
            <Tabs.Panel value="node-map">
              <NodeMapStyleSection
                id="node-map-style"
                title="Node map style"
                own={own}
                choices={choices}
              />
            </Tabs.Panel>
            <Tabs.Panel value="saved-filters">
              <SavedFiltersSection id="saved-filters" title="Saved filters" />
            </Tabs.Panel>
            <Tabs.Panel value="browser-data">
              <BrowserDataTab onReset={own.discard} />
            </Tabs.Panel>
          </div>
          {own.dirty && (
            <SaveBar
              wide={wide}
              changes={own.changeCount}
              tabs={[TABS['node-map'].label]}
              reason={reason}
              lastUsed={lastUsed}
              onSave={onSave}
              onDiscard={onDiscard}
            />
          )}
        </Tabs>
      </div>
      <LeaveGuard dirty={own.dirty} onDiscard={own.discard} tabs={PROFILE_TABS} />
    </FormPage>
  );
}
