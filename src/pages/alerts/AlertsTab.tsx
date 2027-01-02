import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { focusableHeading, focusIfLost, pageHeading } from '../../app/focus';
import { ALERTS_CHOICE_KEY, useKeptChoice } from '../../app/keptChoice';
import { useRole } from '../../app/role';
import { withChanges, withParams } from '../../app/withParams';
import { backToOpener } from '../../components/actions/backToOpener';
import { menuItems } from '../../components/actions/menuItems';
import {
  NodeActionDialogs,
  type NodeActionRequest,
} from '../../components/actions/NodeActionDialogs';
import { NoDataYet } from '../../components/NoDataYet';
import { DrawerSlot } from '../../components/AppDrawer';
import { Panel } from '../../components/Panel';
import { useConfig } from '../../config';
import { ALERTS_GROUP_BY } from '../../data/alertRules';
import { hasSlurm } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import {
  selectAlerts,
  selectHosts,
  selectNow,
  selectReads,
  selectSilences,
  selectUnreached,
  useSnapshot,
  useSource,
} from '../../data/source';
import { AlertDetail } from './AlertDetail';
import { AlertFilters } from './AlertFilters';
import { AlertGroups } from './AlertGroups';
import type { SilenceHandlers } from './AlertRows';
import type { SectionsHandle } from './AlertSections';
import { ByCause } from './ByCause';
import { ALERT_FILTER_KEYS, alertFilterFromParams, alertFilterToParams } from './filterParams';
import { filterAlerts, groupAlerts, type AlertFilter } from './groups';
import { Routing } from './Routing';
import { Silences } from './Silences';
import { unanswered, unknownLabel } from './unanswered';
import { Unreached } from './Unreached';
import { SILENCE_HOURS, useAlertActions } from './useAlertActions';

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
  const source = useSource();
  const { can } = source;
  const { role, canRead, canSilence } = useRole();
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
  // replaces the entry (typing is not a step to go back through). Beside an open drawer, the entry
  // loses its marker: Close would go back to the filters from before the drawer.
  const paramsKey = params.toString();
  const filter = useMemo(() => alertFilterFromParams(new URLSearchParams(paramsKey)), [paramsKey]);
  const scope = useMemo(() => alertFilterToParams(filter).toString(), [filter]);
  const setFilter = useCallback(
    (next: AlertFilter) =>
      setParams((current) => withParams(current, ALERT_FILTER_KEYS, alertFilterToParams(next)), {
        replace: true,
        state: openFp === null ? state : null,
      }),
    [setParams, state, openFp]
  );
  // Sets or clears ?alert=; the other parameters stay as they are.
  const setAlert = useCallback(
    (fp: string | null, options: { replace: boolean; state?: unknown }) =>
      setParams((current) => withChanges(current, { alert: fp }), options),
    [setParams]
  );
  // From an open drawer (a related alert, or the same alert under a new fingerprint), and from a row
  // beside it: the entry is replaced and keeps its marker.
  const replaceWith = useCallback(
    (fp: string) => setAlert(fp, { replace: true, state }),
    [setAlert, state]
  );
  // `instance` says that the drawer shows another alert, which starts at its title, wherever the
  // change came from: a row, a related alert, the button of a notification. A rename keeps it. Set
  // while rendering, so that the alert that comes is never seen at the place of the one before.
  const [shownFp, setShownFp] = useState(openFp);
  const [instance, setInstance] = useState(0);
  const [renamed, setRenamed] = useState<{ from: string; to: string } | null>(null);
  if (openFp !== null && openFp !== shownFp) {
    setShownFp(openFp);
    if (renamed?.from !== shownFp || renamed.to !== openFp) setInstance(instance + 1);
  }
  // A drawer that leaves does not come back under its new name.
  const rename = useCallback(
    (fp: string) => {
      if (openFp === null) return;
      setRenamed({ from: openFp, to: fp });
      replaceWith(fp);
    },
    [openFp, replaceWith]
  );
  // From the list: one new entry, marked. Back from the drawer then returns to the list.
  const open = useCallback(
    (fp: string) => {
      // Beside an open drawer, another row takes its place: one step back still closes it.
      if (openFp === null) setAlert(fp, { replace: false, state: { alertDrawer: true } });
      else if (openFp !== fp) replaceWith(fp);
    },
    [openFp, setAlert, replaceWith]
  );
  const close = useCallback(() => {
    if (marked) void navigate(-1);
    else setAlert(null, { replace: true, state });
  }, [marked, navigate, setAlert, state]);
  // When the drawer closes, the focus goes to the row of the alert it showed last (after related
  // navigation that is not always the row it was opened from). While that row is not drawn, it stays
  // on what the drawer gave it back to, or goes to the group when that is nothing: a deep link, where
  // nothing was focused before the drawer.
  const lastFp = useRef<string | null>(null);
  const list = useRef<SectionsHandle>(null);
  useEffect(() => {
    if (openFp !== null) {
      lastFp.current = openFp;
      return;
    }
    if (lastFp.current === null) return;
    list.current?.focusAlert(lastFp.current);
    lastFp.current = null;
    // It has no group when it is over, or the filters leave it out.
    focusIfLost();
  }, [openFp]);
  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const shown = useMemo(() => filterAlerts(alerts, filter, byName), [alerts, filter, byName]);
  const groups = useMemo(() => groupAlerts(shown), [shown]);
  const site = useConfig().alerts.groupBy;
  const [groupBy, setGroupBy] = useKeptChoice({
    key: ALERTS_CHOICE_KEY,
    site,
    offered: ALERTS_GROUP_BY,
    start: site,
  });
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
  // The dialog that silences a rack: here, so that it stays when its line goes, with what was typed.
  const [rack, setRack] = useState<(NodeActionRequest & { name: string; where: string }) | null>(
    null
  );
  const closeRack = useCallback(() => setRack(null), []);
  const silence = useMemo<SilenceHandlers | null>(
    () =>
      canSilence
        ? {
            alert: actions.silence,
            host: actions.silenceHost,
            rack: (line, name, opener) => {
              const snapshot = source.getSnapshot();
              const names = new Set(line.hosts);
              const item = menuItems(
                snapshot.hosts.filter((h) => names.has(h.name)),
                { role, can, sources: snapshot.sources, silences: snapshot.silences }
              ).find((i) => i.key === 'silence');
              if (item === undefined) return;
              const group = opener
                .closest('[data-section]')
                ?.querySelector<HTMLElement>('[data-group]');
              setRack({
                item,
                name,
                where: `${name} in rack ${line.rack}`,
                returnFocus: backToOpener({ current: opener }, () =>
                  group?.isConnected ? group : focusableHeading(pageHeading())
                ),
              });
            },
          }
        : null,
    [canSilence, actions, source, role, can]
  );
  const shared = {
    ref: list,
    scope,
    inventory: hosts,
    hosts: byName,
    now,
    pendingUnknown: filter.state === 'all' && reads.pending.asOf === null,
    refreshError,
    unknown: unknownLabel(filter, reads, alerts, byName),
    onOpen: open,
    silence,
  };
  return (
    <div className="flex flex-col gap-4">
      <AlertFilters filter={filter} onChange={setFilter} groupBy={groupBy} onGroupBy={setGroupBy} />
      <Unreached unreached={unreached} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {waiting !== null ? (
          <Panel title="Alerts" flush>
            <NoDataYet waiting={waiting} />
          </Panel>
        ) : groupBy === 'cause' ? (
          <ByCause alerts={shown} {...shared} />
        ) : (
          <AlertGroups
            groups={groups}
            total={shown.length}
            pendingOnly={reads.alerts.asOf === null}
            {...shared}
          />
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
      <NodeActionDialogs
        request={rack}
        alertname={rack?.name}
        context={rack?.where ?? null}
        prefill=""
        hours={SILENCE_HOURS}
        onClose={closeRack}
      />
      <DrawerSlot of={openFp}>
        {(fp) => (
          <AlertDetail
            fp={fp}
            subject={instance}
            onClose={close}
            onOpen={replaceWith}
            onRename={rename}
          />
        )}
      </DrawerSlot>
    </div>
  );
}
