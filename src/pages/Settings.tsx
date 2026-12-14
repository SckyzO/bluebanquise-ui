import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
import { useSearchParams } from 'react-router';
import { ConfigurationTab } from './settings/ConfigurationTab';
import { PreferencesTab } from './settings/PreferencesTab';

const TABS = ['preferences', 'configuration'] as const;
type TabKey = (typeof TABS)[number];

// Anything else, missing included, is the first tab.
const tabOf = (param: string | null): TabKey => TABS.find((tab) => tab === param) ?? 'preferences';

export function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Settings"
        description="Your preferences, and the cluster configuration for an admin"
      />
      <Tabs
        value={tab}
        onChange={(next) => {
          // The tab is a view of the page, not a place to come back to: the other parameters stay.
          const merged = new URLSearchParams(params);
          merged.set('tab', next);
          setParams(merged, { replace: true });
        }}
      >
        <Tabs.List>
          <Tabs.Trigger value="preferences">Preferences</Tabs.Trigger>
          <Tabs.Trigger value="configuration">Configuration</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Panel value="preferences" className="flex max-w-3xl flex-col gap-6 pt-4">
          <PreferencesTab />
        </Tabs.Panel>
        <Tabs.Panel value="configuration" className="flex max-w-3xl flex-col gap-6 pt-4">
          <ConfigurationTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
