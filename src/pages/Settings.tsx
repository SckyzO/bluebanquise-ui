import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
import { ConfigurationTab } from './settings/ConfigurationTab';
import { OLD_TABS } from './settings/oldTabs';
import { PreferencesTab } from './settings/PreferencesTab';
import { useTabParam } from './tabParam';

export function Settings() {
  const [tab, setTab] = useTabParam(OLD_TABS);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Settings"
        description="Your preferences, and the cluster configuration for an admin"
      />
      <Tabs value={tab} onChange={(next) => setTab(OLD_TABS.of(next))}>
        <Tabs.List>
          <Tabs.Trigger value="preferences">Preferences</Tabs.Trigger>
          <Tabs.Trigger value="configuration">Configuration</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Panel value="preferences" className="pt-4">
          <PreferencesTab />
        </Tabs.Panel>
        <Tabs.Panel value="configuration" className="pt-4">
          <ConfigurationTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
