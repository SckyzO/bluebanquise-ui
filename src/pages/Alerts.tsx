import { Tabs } from '@sckyzo/cosmos-react';
import { useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router';
import { alertmanagerUrl, prometheusAlertsUrl } from '../app/links';
import { RULES_KEYS, RULES_TAB } from '../app/rulesTab';
import { withParams } from '../app/withParams';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { SavedFilters } from '../components/SavedFilters';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { selectAlerts, useSnapshot, useSource } from '../data/source';
import { AlertsTab } from './alerts/AlertsTab';
import { ALERT_FILTER_KEYS } from './alerts/filterParams';
import { RulesTab } from './alerts/RulesTab';
import { defineTabs } from './tabParam';
import { PageHead } from '../components/PageHead';
import { PageFrame } from '../components/PageFrame';

const TABS = defineTabs(['alerts', RULES_TAB]);

/** What each tab keeps in the address, both of them `q`: none of it follows into the other. */
const TAB_PARAMS = {
  alerts: [...ALERT_FILTER_KEYS, 'alert'],
  [RULES_TAB]: RULES_KEYS,
};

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
  const onRules = tab === RULES_TAB;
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
    <PageFrame>
      <PageHead
        title="Alerts"
        description="Alertmanager, with the Prometheus rules and the BlueBanquise Supervision exporter"
        settings={<SavedFilters page="alerts" />}
        links={
          onRules ? (
            <ExternalLinkButton isInHead label="Prometheus" url={prometheusAlertsUrl(links)} />
          ) : (
            <ExternalLinkButton isInHead label="Alertmanager" url={alertmanagerUrl(links)} />
          )
        }
      />
      <Tabs value={tab} onChange={setTab}>
        <Tabs.List>
          <Tabs.Trigger value="alerts" badge={answered ? alerts.length : undefined}>
            Alerts
          </Tabs.Trigger>
          <Tabs.Trigger
            value={RULES_TAB}
            badge={rules.data === null ? undefined : new Set(rules.data.map((r) => r.name)).size}
          >
            Rules
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Panel value="alerts">
          <AlertsTab />
        </Tabs.Panel>
        <Tabs.Panel value={RULES_TAB}>
          <RulesTab rules={rules} onRetry={source.refresh} />
        </Tabs.Panel>
      </Tabs>
    </PageFrame>
  );
}
