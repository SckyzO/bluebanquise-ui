import { Badge, Button, EmptyState, RelativeTime, useShortcut } from '@sckyzo/cosmos-react';
import { BellOff, ChevronRight, VolumeX } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AlertStateBadge } from '../../components/AlertStateBadge';
import { focusHeading } from '../../app/focus';
import { usePreferences } from '../../app/preferencesContext';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { SeverityBadge } from '../../components/SeverityBadge';
import { useConfig } from '../../config';
import type { Alert, Host } from '../../data/model';
import { alertTitle } from './alertTitle';
import type { AlertGroup } from './groups';
import { SILENCE_HOURS } from './useAlertActions';

/** Silencing one alert, or every alert of a host: both for `SILENCE_HOURS`. */
interface SilenceHandlers {
  alert: (a: Alert) => void;
  host: (host: string) => void;
}

function GroupRows({
  alerts,
  hosts,
  now,
  silence,
  onOpen,
}: {
  alerts: Alert[];
  hosts: ReadonlyMap<string, Host>;
  now: number;
  silence: SilenceHandlers | null;
  onOpen: (fp: string) => void;
}) {
  const { hosts: rules } = useConfig();
  return (
    <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
      {alerts.map((a) => (
        <li
          key={a.fp}
          data-row=""
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 ps-12 text-sm"
        >
          <span className="w-20 shrink-0 font-mono">
            {a.host === null || !hosts.has(a.host) ? (
              (a.host ?? '—')
            ) : (
              <Link to={`/hosts/${a.host}`} className="underline-offset-2 hover:underline">
                {a.host}
              </Link>
            )}
          </span>
          <button
            type="button"
            data-alert-fp={a.fp}
            onClick={() => onOpen(a.fp)}
            className="focus-visible:focus-indicator flex min-w-48 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-start hover:underline"
          >
            <span className="sr-only">{alertTitle(a, rules)}: </span>
            <span className="min-w-48 flex-1 break-words">{a.summary}</span>
            <AlertStateBadge state={a.state} />
            <span className="w-24 shrink-0 text-xs text-(--color-text-secondary)">
              <RelativeTime value={a.since} now={now} />
            </span>
          </button>
          {silence !== null && (
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={VolumeX}
                disabled={a.state === 'silenced'}
                onClick={() => silence.alert(a)}
              >
                Silence {SILENCE_HOURS} h
                <span className="sr-only">
                  : {a.name} on {a.host ?? 'all hosts'}
                </span>
              </Button>
              {a.host !== null && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={VolumeX}
                  onClick={() => silence.host(a.host!)}
                >
                  Silence host {SILENCE_HOURS} h<span className="sr-only">: {a.host}</span>
                </Button>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

const ROW = '[data-alert-fp]';

/**
 * The alerts by alertname, each group foldable. The first one starts open, and stays the one open
 * by default when the counts reorder the groups; a choice of the user (open or folded) is kept for
 * the group while it exists. `silence` is null where the user cannot silence: the rows then have no
 * silence button. A click on a row calls `onOpen` with its fingerprint. Only a machine of `hosts`,
 * the host list, links to its page. `pendingOnly` while
 * Alertmanager has not answered: the alerts are the pending ones of Prometheus, and nobody has said
 * how many fire. `pendingUnknown` while Prometheus has not, and the pending ones belong in the list.
 * `refreshError` is why the alerts of Alertmanager are old, null when they are not. `unknown` is why
 * a filter can match nothing on this site.
 */
export function AlertGroups({
  groups,
  hosts,
  now,
  total,
  pendingOnly,
  pendingUnknown,
  refreshError,
  unknown,
  silence,
  onOpen,
}: {
  groups: AlertGroup[];
  hosts: ReadonlyMap<string, Host>;
  now: number;
  total: number;
  pendingOnly: boolean;
  pendingUnknown: boolean;
  refreshError: string | null;
  unknown: string | null;
  silence: SilenceHandlers | null;
  onOpen: (fp: string) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const list = useRef<HTMLDivElement>(null);
  // The group open by default is the first one of the first list shown, by name: the counts that
  // sort the groups change as alerts are silenced, and the group must not fold under the user.
  const [initial, setInitial] = useState<string | null>(null);
  if (initial === null && groups.length > 0) setInitial(groups[0]!.name);
  // While that group is gone (a filter drops it), the first one stands in.
  const byDefault = groups.some((g) => g.name === initial) ? initial : groups[0]?.name;
  const isOpen = (g: AlertGroup) => chosen[g.name] ?? g.name === byDefault;

  // The row the focus is on, and the order the groups had: a focused row can leave the page (its
  // group folds, a filter drops it) or be moved by a reorder, which drops the focus on <body>.
  const panel = useRef<HTMLDivElement>(null);
  const lastRow = useRef<{ el: HTMLElement; group: string } | null>(null);
  const lastOrder = useRef('');
  useLayoutEffect(() => {
    const order = groups.map((g) => g.name).join('\n');
    const reordered = order !== lastOrder.current;
    lastOrder.current = order;
    const last = lastRow.current;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (last === null || !lost || !(reordered || !last.el.isConnected)) return;
    const target = last.el.isConnected
      ? last.el
      : list.current?.querySelector<HTMLElement>(`[data-group="${CSS.escape(last.group)}"]`);
    if (target) {
      target.focus();
    } else {
      // A filter dropped the row and its group header: the heading of the list takes the focus
      // rather than the page.
      lastRow.current = null;
      focusHeading(panel.current?.querySelector<HTMLElement>('h2'));
    }
  });

  // The visible row buttons, in document order: a folded group renders none.
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>(ROW) ?? [])];
  // The row button the focus is on or inside (the silence buttons belong to their row).
  const focusedRow = () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !list.current?.contains(active)) return null;
    return (
      active.closest<HTMLElement>(ROW) ??
      active.closest('li[data-row]')?.querySelector<HTMLElement>(ROW) ??
      null
    );
  };
  // Roving focus: from a row (or any element of the list) to the next or previous row; with the
  // focus elsewhere, to the first or the last. At the ends it stays put.
  const move = (step: 1 | -1) => {
    const all = rows();
    if (all.length === 0) return;
    const anchor =
      focusedRow() ??
      (list.current?.contains(document.activeElement) ? document.activeElement : null);
    if (anchor === null) {
      (step === 1 ? all[0] : all.at(-1))?.focus();
      return;
    }
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    const after = (row: HTMLElement) => (anchor.compareDocumentPosition(row) & FOLLOWING) !== 0;
    const next =
      step === 1
        ? all.find((r) => r !== anchor && after(r))
        : [...all].reverse().find((r) => r !== anchor && !after(r));
    next?.focus();
  };
  const focusedAlert = () => {
    const fp = focusedRow()?.dataset.alertFp;
    return groups.flatMap((g) => g.alerts).find((a) => a.fp === fp) ?? null;
  };
  // x: the group of the focused row, or the group whose header has the focus.
  const toggleGroup = () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !list.current?.contains(active)) return;
    const name = focusedAlert()?.name ?? active.dataset.group;
    const index = groups.findIndex((g) => g.name === name);
    if (index < 0) return;
    const open = isOpen(groups[index]!);
    setChosen((now) => ({ ...now, [groups[index]!.name]: !open }));
    // A focused row goes away with its group: the focus goes to the group's header.
    if (open && active.dataset.group === undefined) {
      list.current.querySelector<HTMLElement>(`[data-group="${CSS.escape(name!)}"]`)?.focus();
    }
  };
  const { single } = usePreferences().preferences.keyboard;
  useShortcut('j', () => move(1), { enabled: single, repeat: true });
  useShortcut('k', () => move(-1), { enabled: single, repeat: true });
  useShortcut('x', toggleGroup, { enabled: single });
  useShortcut(
    's',
    () => {
      const alert = focusedAlert();
      if (alert !== null && alert.state !== 'silenced') silence?.alert(alert);
    },
    { enabled: single && silence !== null }
  );
  useShortcut(
    'shift+s',
    () => {
      const host = focusedAlert()?.host;
      if (host != null) silence?.host(host);
    },
    { enabled: single && silence !== null }
  );
  return (
    <div ref={panel}>
      <Panel
        title="Alerts"
        sub={`${total} alert${total === 1 ? '' : 's'} in ${groups.length} group${groups.length === 1 ? '' : 's'}, grouped by alertname${pendingUnknown ? '. The pending ones are not known.' : ''}`}
        flush
      >
        <RefreshError error={refreshError} className="px-4 py-2" />
        {groups.length === 0 ? (
          <EmptyState
            compact
            icon={BellOff}
            title="No alert matches"
            description={unknown ?? 'Change the filters above.'}
          />
        ) : (
          <div
            ref={list}
            // The list was left for the page (a click on a blank part, another control): the row
            // is not the one to give the focus back to. Checked once the render that may have
            // moved the row is over, which refocuses it and so keeps the list.
            onBlur={(e) => {
              const to = e.relatedTarget;
              if (to instanceof Node && e.currentTarget.contains(to)) return;
              queueMicrotask(() => {
                if (!list.current?.contains(document.activeElement)) lastRow.current = null;
              });
            }}
            onFocus={(e) => {
              const row = e.target.closest<HTMLElement>(ROW);
              const group = groups.find((g) => g.alerts.some((a) => a.fp === row?.dataset.alertFp));
              lastRow.current =
                row !== null && group !== undefined ? { el: row, group: group.name } : null;
            }}
          >
            <ul>
              {groups.map((g) => {
                const open = isOpen(g);
                return (
                  <li key={g.name} className="border-t border-(--color-border) first:border-t-0">
                    <button
                      type="button"
                      aria-expanded={open}
                      data-group={g.name}
                      onClick={() => setChosen((now) => ({ ...now, [g.name]: !open }))}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-start hover:bg-(--color-bg-elevated)"
                    >
                      <ChevronRight
                        aria-hidden
                        className={`size-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
                      />
                      <SeverityBadge severity={g.severity} />
                      <span className="font-semibold">{g.name}</span>
                      <Badge size="sm">{g.alerts.length}</Badge>
                      <span className="min-w-0 flex-1 truncate text-sm text-(--color-text-secondary)">
                        {g.alerts.length > 1
                          ? `${pendingOnly ? `${g.alerts.length} pending` : `${g.firing} firing`}${g.hosts === '' ? '' : ` on ${g.hosts}`}`
                          : g.alerts[0]!.summary}
                      </span>
                      {g.racks.map((rack) => (
                        <Badge key={rack} size="sm" className="font-mono">
                          rack={rack}
                        </Badge>
                      ))}
                    </button>
                    {open && (
                      <GroupRows
                        alerts={g.alerts}
                        hosts={hosts}
                        now={now}
                        silence={silence}
                        onOpen={onOpen}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Panel>
    </div>
  );
}
