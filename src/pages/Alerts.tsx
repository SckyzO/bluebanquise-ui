import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
import { useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router';
import { alertmanagerUrl, prometheusAlertsUrl } from '../app/links';
import { withParams } from '../app/withParams';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { SavedFilters } from '../components/SavedFilters';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { useSnapshot, useSource } from '../data/source';
import { AlertsTab } from './alerts/AlertsTab';
import { ALERT_FILTER_KEYS } from './alerts/filterParams';
import { RulesTab } from './alerts/RulesTab';
import { defineTabs } from './tabParam';

const TABS = defineTabs(['alerts', 'rules']);

/** What each tab keeps in the address, both of them `q`: none of it follows into the other. */
const TAB_PARAMS = {
  alerts: [...ALERT_FILTER_KEYS, 'alert'],
  rules: ['q', 'rule'],
};

const selectAlerts = (s: Snapshot) => s.alerts;
const selectAnswered = (s: Snapshot) => s.reads.alerts.asOf !== null;

const notRead = () => () => {};

/**
 * The alerts and, in a second tab, the alert rules Prometheus runs, for every role. The rules are
 * read while their tab is open; over the alerts, their count is that of the last answer.
 */
export function Alerts() {
  const alerts = useSnapshot(selectAlerts);
  const answered = useSnapshot(selectAnswered);
  const { rules: source } = useSource();
  const { links } = useConfig();
  const [params, setParams] = useSearchParams();
  const tab = TABS.of(params.get('tab'));
  const onRules = tab === 'rules';
  const rules = useSyncExternalStore(onRules ? source.subscribe : notRead, source.get);

  // Alerts, the first tab, has no parameter. A tab change replaces the entry, as on Hosts.
  const setTab = (value: string) => {
    const next = TABS.of(value);
    if (next === tab) return;
    const named = new URLSearchParams(next === TABS.keys[0] ? {} : { tab: next });
    setParams((current) => withParams(current, ['tab', ...TAB_PARAMS[tab]], named), {
      replace: true,
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Alerts"
        description="Alertmanager, with the Prometheus rules and the BlueBanquise Supervision exporter"
        actions={
          <>
            <SavedFilters page="alerts" />
            {onRules ? (
              <ExternalLinkButton label="Prometheus" url={prometheusAlertsUrl(links)} />
            ) : (
              <ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links)} />
            )}
          </>
        }
      />
      <Tabs value={tab} onChange={setTab}>
        <Tabs.List>
          <Tabs.Trigger value="alerts" badge={answered ? alerts.length : undefined}>
            Alerts
          </Tabs.Trigger>
          <Tabs.Trigger
            value="rules"
            badge={rules.data === null ? undefined : new Set(rules.data.map((r) => r.name)).size}
          >
            Rules
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Panel value="alerts">
          <AlertsTab />
        </Tabs.Panel>
        <Tabs.Panel value="rules">
          <RulesTab rules={rules} onRetry={source.refresh} />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
