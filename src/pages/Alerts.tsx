import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { AlertDetail } from './alerts/AlertDetail';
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
  const [params, setParams] = useSearchParams();
  const openFp = params.get('alert');
  // Opens an alert, or closes the drawer with null; the other parameters stay as they are.
  const setOpen = useCallback(
    (fp: string | null) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (fp === null) next.delete('alert');
        else next.set('alert', fp);
        return next;
      }),
    [setParams]
  );
  // The drawer gives the focus back to the row it was opened from, when the row is still there.
  const lastFp = useRef<string | null>(null);
  useEffect(() => {
    if (openFp !== null) {
      lastFp.current = openFp;
      return;
    }
    if (lastFp.current === null) return;
    document.querySelector<HTMLElement>(`[data-alert-fp="${CSS.escape(lastFp.current)}"]`)?.focus();
    lastFp.current = null;
  }, [openFp]);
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
          onOpen={setOpen}
          silence={canAct ? { alert: actions.silence, host: actions.silenceHost } : null}
        />
        <div className="flex flex-col gap-6">
          <Silences silences={silences} now={now} onExpire={canAct ? actions.expire : null} />
          <Routing />
        </div>
      </div>
      {openFp !== null && (
        <AlertDetail fp={openFp} onClose={() => setOpen(null)} onOpen={setOpen} />
      )}
    </div>
  );
}
