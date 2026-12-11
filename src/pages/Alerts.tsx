import { PageHeader } from '@sckyzo/cosmos-react';
import { useMemo, useState } from 'react';
import { useRole } from '../app/role';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { AlertFilters } from './alerts/AlertFilters';
import { AlertGroups } from './alerts/AlertGroups';
import { filterAlerts, groupAlerts, SEVERITIES, type AlertFilter } from './alerts/groups';
import { Routing } from './alerts/Routing';
import { Silences } from './alerts/Silences';
import { useAlertActions } from './alerts/useAlertActions';
import { alertmanagerUrl } from '../app/links';

const selectAlerts = (s: Snapshot) => s.alerts;
const selectSilences = (s: Snapshot) => s.silences;
const selectNow = (s: Snapshot) => s.now;

export function Alerts() {
  const alerts = useSnapshot(selectAlerts);
  const silences = useSnapshot(selectSilences);
  const now = useSnapshot(selectNow);
  const { links } = useConfig();
  const { canAct } = useRole();
  const actions = useAlertActions();
  const [filter, setFilter] = useState<AlertFilter>({
    severities: new Set(SEVERITIES),
    state: 'all',
    query: '',
  });
  const shown = useMemo(() => filterAlerts(alerts, filter), [alerts, filter]);
  const groups = useMemo(() => groupAlerts(shown), [shown]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Alerts"
        description="Alertmanager, with the Prometheus rules and the BlueBanquise Supervision exporter"
        actions={<ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links)} />}
      />
      <AlertFilters filter={filter} onChange={setFilter} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <AlertGroups
          groups={groups}
          now={now}
          total={shown.length}
          silence={canAct ? { alert: actions.silence, host: actions.silenceHost } : null}
        />
        <div className="flex flex-col gap-6">
          <Silences silences={silences} now={now} onExpire={canAct ? actions.expire : null} />
          <Routing />
        </div>
      </div>
    </div>
  );
}
