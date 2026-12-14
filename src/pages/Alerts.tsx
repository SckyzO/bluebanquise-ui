import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { SavedFilters } from '../components/SavedFilters';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { AlertDetail } from './alerts/AlertDetail';
import { AlertFilters } from './alerts/AlertFilters';
import { AlertGroups } from './alerts/AlertGroups';
import {
  ALERT_FILTER_KEYS,
  alertFilterFromParams,
  alertFilterToParams,
} from './alerts/filterParams';
import { filterAlerts, groupAlerts, type AlertFilter } from './alerts/groups';
import { Routing } from './alerts/Routing';
import { Silences } from './alerts/Silences';
import { useAlertActions } from './alerts/useAlertActions';
import { alertmanagerUrl } from '../app/links';
import { useUrlDraft } from './useUrlDraft';
import { withParams } from './withParams';

const selectAlerts = (s: Snapshot) => s.alerts;
const selectSilences = (s: Snapshot) => s.silences;
const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

export function Alerts() {
  const alerts = useSnapshot(selectAlerts);
  const silences = useSnapshot(selectSilences);
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const { links } = useConfig();
  const { canAct } = useRole();
  const actions = useAlertActions();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { alertDrawer?: boolean } | null };
  // An empty ?alert= is a closed drawer.
  const openFp = params.get('alert') || null;
  // The entry that opened the drawer from the list carries a marker, so that Close can go back
  // to the list; an entry from a link (?alert= on load) has none and Close replaces it.
  const marked = state?.alertDrawer === true;
  // The filters live in the URL, next to ?alert=: a reload or a shared link keeps them. A change
  // replaces the entry (typing is not a step to go back through) and keeps its marker.
  const paramsKey = params.toString();
  const inUrl = useMemo(() => alertFilterFromParams(new URLSearchParams(paramsKey)), [paramsKey]);
  const setFilter = useCallback(
    (next: AlertFilter) =>
      setParams((current) => withParams(current, ALERT_FILTER_KEYS, alertFilterToParams(next)), {
        replace: true,
        state,
      }),
    [setParams, state]
  );
  // The search keeps a draft, so that the keys typed never wait for the router.
  const [query, setQuery] = useUrlDraft(inUrl.query, (q) =>
    setParams(
      (current) =>
        withParams(
          current,
          ALERT_FILTER_KEYS,
          alertFilterToParams({ ...alertFilterFromParams(current), query: q })
        ),
      { replace: true, state }
    )
  );
  const filter = useMemo(() => ({ ...inUrl, query }), [inUrl, query]);
  const change = (next: AlertFilter) => {
    if (next.query !== query) setQuery(next.query);
    else setFilter(next);
  };
  // Sets or clears ?alert=; the other parameters stay as they are.
  const setAlert = useCallback(
    (fp: string | null, options: { replace: boolean; state?: unknown }) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (fp === null) next.delete('alert');
        else next.set('alert', fp);
        return next;
      }, options),
    [setParams]
  );
  // From the list: one new entry, marked. Back from the drawer then returns to the list.
  const open = useCallback(
    (fp: string) => setAlert(fp, { replace: false, state: { alertDrawer: true } }),
    [setAlert]
  );
  // From the drawer (a related alert, or the same alert under a new fingerprint): the entry is
  // replaced and keeps its marker. `instance` remounts the drawer for a related alert, so that
  // the focus starts again inside it when the clicked button goes away; a rename keeps it.
  const [instance, setInstance] = useState(0);
  const replaceWith = useCallback(
    (fp: string) => setAlert(fp, { replace: true, state }),
    [setAlert, state]
  );
  const openRelated = useCallback(
    (fp: string) => {
      setInstance((n) => n + 1);
      replaceWith(fp);
    },
    [replaceWith]
  );
  const close = useCallback(() => {
    if (marked) void navigate(-1);
    else setAlert(null, { replace: true, state });
  }, [marked, navigate, setAlert, state]);
  // When the drawer closes, the focus goes to the row of the alert it showed last (after related
  // navigation that is not always the row it was opened from), if that row is still there. This
  // matters most for a deep link, where nothing was focused before the drawer.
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
  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const shown = useMemo(() => filterAlerts(alerts, filter, byName), [alerts, filter, byName]);
  const groups = useMemo(() => groupAlerts(shown), [shown]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Alerts"
        description="Alertmanager, with the Prometheus rules and the BlueBanquise Supervision exporter"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SavedFilters page="alerts" />
            <ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links)} />
          </div>
        }
      />
      <AlertFilters filter={filter} onChange={change} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <AlertGroups
          groups={groups}
          now={now}
          total={shown.length}
          onOpen={open}
          silence={canAct ? { alert: actions.silence, host: actions.silenceHost } : null}
        />
        <div className="flex flex-col gap-6">
          <Silences silences={silences} now={now} onExpire={canAct ? actions.expire : null} />
          <Routing />
        </div>
      </div>
      {openFp !== null && (
        <AlertDetail
          key={instance}
          fp={openFp}
          onClose={close}
          onOpen={openRelated}
          onRename={replaceWith}
        />
      )}
    </div>
  );
}
