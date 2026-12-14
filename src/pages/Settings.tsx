import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
import { useSearchParams } from 'react-router';
import { ConfigurationTab } from './settings/ConfigurationTab';
import { PreferencesTab } from './settings/PreferencesTab';

const TABS = ['preferences', 'configuration'] as const;
type TabKey = (typeof TABS)[number];

// Anything else, missing included, is the first tab.
const tabOf = (param: string | null): TabKey => TABS.find((tab) => tab === param) ?? 'preferences';

export { SettingsSection } from './settings/SettingsSection';

export function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader as="h1" title="Settings" description="Preferences for you, configuration for the admin" />
      <Tabs value={tab} onChange={(next) => setParams({ tab: next })}>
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
