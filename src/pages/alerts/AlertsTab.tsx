import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { focusIfLost, focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { withParams } from '../../app/withParams';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import type { Snapshot } from '../../data/model';
import { hasSlurm } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot, useSource } from '../../data/source';
import { AlertDetail } from './AlertDetail';
import { AlertFilters } from './AlertFilters';
import { AlertGroups } from './AlertGroups';
import { ALERT_FILTER_KEYS, alertFilterFromParams, alertFilterToParams } from './filterParams';
import { filterAlerts, groupAlerts, type AlertFilter } from './groups';
import { Routing } from './Routing';
import { Silences } from './Silences';
import { unanswered, unknownLabel } from './unanswered';
import { Unreached } from './Unreached';
import { useAlertActions } from './useAlertActions';

const selectAlerts = (s: Snapshot) => s.alerts;
const selectSilences = (s: Snapshot) => s.silences;
const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;
const selectReads = (s: Snapshot) => s.reads;
const selectUnreached = (s: Snapshot) => s.unreached;

/**
 * The alerts with their filters, the silences and the routing. The filters and the open alert live in
 * the address.
 */
export function AlertsTab() {
  const alerts = useSnapshot(selectAlerts);
  const silences = useSnapshot(selectSilences);
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const unreached = useSnapshot(selectUnreached);
  const { can } = useSource();
  const { canRead, canSilence } = useRole();
  const slurmInstalled = useSnapshot(hasSlurm);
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
  const filter = useMemo(() => alertFilterFromParams(new URLSearchParams(paramsKey)), [paramsKey]);
  const setFilter = useCallback(
    (next: AlertFilter) =>
      setParams((current) => withParams(current, ALERT_FILTER_KEYS, alertFilterToParams(next)), {
        replace: true,
        state,
      }),
    [setParams, state]
  );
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
      // The button of a notification changes the alert under an open drawer: like a related one, it
      // starts again when what had the focus went with the last alert.
      if (lastFp.current !== null && lastFp.current !== openFp && focusIsLost()) {
        setInstance((n) => n + 1);
      }
      lastFp.current = openFp;
      return;
    }
    if (lastFp.current === null) return;
    document.querySelector<HTMLElement>(`[data-alert-fp="${CSS.escape(lastFp.current)}"]`)?.focus();
    lastFp.current = null;
    // Its row is not in the page when its group is folded, or the filters leave it out.
    focusIfLost();
  }, [openFp]);
  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const shown = useMemo(() => filterAlerts(alerts, filter, byName), [alerts, filter, byName]);
  const groups = useMemo(() => groupAlerts(shown), [shown]);
  const waiting = unanswered(filter, reads, shown.length, canRead, slurmInstalled);
  // Why the list is old, by the tool that gives it: Prometheus the pending ones, Alertmanager the
  // others.
  const pendingError =
    filter.state === 'pending' || filter.state === 'all'
      ? readRefreshError(reads.pending, 'Prometheus')
      : null;
  const refreshError =
    (filter.state === 'pending' ? null : readRefreshError(reads.alerts, 'Alertmanager')) ??
    pendingError;
  return (
    <div className="flex flex-col gap-6">
      <AlertFilters filter={filter} onChange={setFilter} />
      <Unreached unreached={unreached} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {waiting === null ? (
          <AlertGroups
            groups={groups}
            hosts={byName}
            now={now}
            total={shown.length}
            pendingOnly={reads.alerts.asOf === null}
            pendingUnknown={filter.state === 'all' && reads.pending.asOf === null}
            refreshError={refreshError}
            unknown={unknownLabel(filter, reads, alerts, byName)}
            onOpen={open}
            silence={canSilence ? { alert: actions.silence, host: actions.silenceHost } : null}
          />
        ) : (
          <Panel title="Alerts" flush>
            <NoDataYet waiting={waiting} />
          </Panel>
        )}
        <div className="flex flex-col gap-6">
          {reads.silences.asOf === null ? (
            <Panel title="Silences" flush>
              <NoDataYet waiting={{ read: reads.silences, source: 'Alertmanager' }} />
            </Panel>
          ) : (
            <Silences
              silences={silences}
              now={now}
              refreshError={readRefreshError(reads.silences, 'Alertmanager')}
              onExpire={canSilence ? actions.expire : null}
            />
          )}
          {can.routing && <Routing />}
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
