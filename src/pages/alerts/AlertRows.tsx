// The alerts of an open group: a line for each when they are few, and past that a line per whole rack
// over a table of the others.
import { Button, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { memo, useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { ACTION_ICONS } from '../../components/actionIcons';
import { AlertStateBadge } from '../../components/AlertStateBadge';
import { AppTable } from '../../components/table/AppTable';
import { CountedSet, Cut, Duration, NodeSet, Nothing } from '../../components/table/cells';
import { isLongSet } from '../../components/table/pageOf';
import { nameWidth, useWindow } from '../../components/table/widths';
import { useConfig } from '../../config';
import { formatDuration } from '../../data/age';
import { countText } from '../../data/clusterSize';
import type { Alert, Host } from '../../data/model';
import { fold } from '../../data/nodeset';
import { alertTitle } from './alertTitle';
import { mainName } from './causes';
import type { RackLine } from './groupLines';
import { SILENCE_HOURS } from './useAlertActions';

/** Silencing for `SILENCE_HOURS`: one alert or every alert of a host at once, a rack from a dialog. */
export interface SilenceHandlers {
  alert: (a: Alert) => void;
  host: (host: string) => void;
  /** `name`: the alert that the dialog opens on. */
  rack: (line: RackLine, name: string, opener: HTMLElement) => void;
}

/** What the rows of a group need, whatever the group. */
export interface RowsProps {
  alerts: Alert[];
  hosts: ReadonlyMap<string, Host>;
  now: number;
  /** null where the user cannot silence: no row has a button. */
  silence: SilenceHandlers | null;
  /** Opens the alert of this fingerprint. */
  onOpen: (fp: string) => void;
}

/** A line per alert, for a group of a few. */
export function GroupRows({
  alerts,
  hosts,
  now,
  silence,
  onOpen,
  named = false,
}: RowsProps & {
  /** Whether a line says the name of its alert, where they are of several. */
  named?: boolean;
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
            <span className="min-w-48 flex-1 break-words">
              {named && (
                // The words before these say it to a screen reader.
                <span aria-hidden className="me-2 font-semibold">
                  {a.name}
                </span>
              )}
              {a.summary}
            </span>
            <AlertStateBadge state={a.state} />
            <span className="w-24 shrink-0 text-xs text-(--color-text-secondary)">
              <RelativeTime value={a.since} now={now} />
            </span>
          </button>
          {silence !== null && (
            <span className="flex gap-2">
              <Button
                size="xs"
                variant="secondary"
                icon={ACTION_ICONS.silence}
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
                  size="xs"
                  variant="secondary"
                  icon={ACTION_ICONS.silence}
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

// The longest set that the line of a rack says whole, in mono characters.
const RACK_SET_MAX = 32;

const STATES: readonly Alert['state'][] = ['firing', 'pending', 'silenced', 'inhibited'];

/** The state of the alerts of a rack, unless they all fire: "20 firing, 12 silenced" when mixed. */
function RackState({ alerts }: { alerts: Alert[] }) {
  const counts = STATES.map((state) => ({
    state,
    n: alerts.filter((a) => a.state === state).length,
  })).filter(({ n }) => n > 0);
  if (counts.length === 1) {
    const { state } = counts[0]!;
    return state === 'firing' ? null : <AlertStateBadge state={state} />;
  }
  return (
    <span className="text-(--color-text-secondary)">
      {counts.map(({ state, n }) => `${countText(n)} ${state}`).join(', ')}
    </span>
  );
}

/**
 * A line per whole rack, with one button for all of it. `name`: the alert its silence is about,
 * unless the filters leave it out: then the one most of its nodes have.
 */
const RackLines = memo(function RackLines({
  racks,
  name,
  silence,
}: {
  racks: RackLine[];
  name: string | null;
  silence: SilenceHandlers | null;
}) {
  return (
    <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
      {racks.map((line) => (
        <li
          key={line.rack}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:ps-12"
        >
          <span className="font-semibold">Rack {line.rack}</span>
          {isLongSet(line.hosts, fold(line.hosts), RACK_SET_MAX) ? (
            <CountedSet hosts={line.hosts} />
          ) : (
            <span className="flex min-w-0 gap-x-1.5">
              <NodeSet hosts={line.hosts} />
              <span className="whitespace-nowrap">
                ({countText(line.hosts.length)}, {line.rack})
              </span>
            </span>
          )}
          <RackState alerts={line.alerts} />
          {silence !== null && (
            <Button
              size="xs"
              variant="secondary"
              icon={ACTION_ICONS.silence}
              className="ms-auto"
              onClick={(e) => {
                const isListed = name !== null && line.alerts.some((a) => a.name === name);
                silence.rack(line, isListed ? name : mainName(line.alerts), e.currentTarget);
              }}
            >
              Silence rack {line.rack} {SILENCE_HOURS} h…
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
});

const fpOfAlert = (a: Alert) => a.fp;

/** The alerts of a group, ten a page. A row opens its alert. */
function AlertsTable({
  label,
  alerts,
  hosts,
  now,
  silence,
  onOpen,
  named,
}: RowsProps & { label: string; named: boolean }) {
  const { roomy, wide } = useWindow();
  const hostWidth = useMemo(
    () =>
      nameWidth(
        alerts.flatMap((a) => a.host ?? []),
        5
      ),
    [alerts]
  );
  const host = useCallback(
    (a: Alert) => {
      if (a.host === null) return <Nothing word="no host" />;
      if (hosts.has(a.host)) return <NodeSet hosts={[a.host]} />;
      return <Cut text={a.host} className="font-mono" />;
    },
    [hosts]
  );
  const button = useCallback(
    (a: Alert) =>
      silence !== null && (
        <Button
          size="xs"
          variant="secondary"
          icon={ACTION_ICONS.silence}
          // No higher than the line it is on: its row is as high as one without it.
          className="-my-1"
          disabled={a.state === 'silenced'}
          onClick={() => silence.alert(a)}
        >
          Silence {SILENCE_HOURS} h
          <span className="sr-only">
            : {a.name} on {a.host ?? 'all hosts'}
          </span>
        </Button>
      ),
    [silence]
  );
  const columns = useMemo<ColumnDef<Alert>[]>(
    () => [
      { key: 'host', label: 'Host', width: hostWidth, render: host },
      {
        key: 'summary',
        label: 'Summary',
        minWidth: '6rem',
        render: (a) => (
          <span className="flex min-w-0 gap-x-2">
            {named && <span className="shrink-0 font-semibold">{a.name}</span>}
            <Cut text={a.summary} />
          </span>
        ),
      },
      {
        key: 'state',
        label: 'State',
        width: '8rem',
        render: (a) => <AlertStateBadge state={a.state} />,
      },
      ...(wide
        ? [
            {
              key: 'rack',
              label: 'Rack',
              width: '6.5rem',
              render: (a: Alert) => {
                const rack = hosts.get(a.host ?? '')?.rack ?? null;
                return rack === null ? (
                  <Nothing word="none" />
                ) : (
                  <Cut text={rack} className="font-mono" />
                );
              },
            },
          ]
        : []),
      ...(roomy
        ? [
            {
              key: 'for',
              label: 'For',
              width: '7rem',
              align: 'end' as const,
              render: (a: Alert) => <Duration ms={now - a.since} />,
              sortable: true,
              // Ascending, the shortest first.
              sortValue: (a: Alert) => -a.since,
            },
          ]
        : []),
      ...(silence === null
        ? []
        : [
            {
              key: 'silence',
              label: <span className="sr-only">Silence</span>,
              width: '8.25rem',
              align: 'end' as const,
              render: button,
            },
          ]),
    ],
    [hostWidth, host, wide, roomy, hosts, now, silence, button, named]
  );
  const phone = useCallback(
    (a: Alert) => ({
      first: (
        <>
          <span className="flex items-center gap-2">
            {host(a)}
            <AlertStateBadge state={a.state} />
          </span>
          {button(a)}
        </>
      ),
      second: `${named ? `${a.name} · ` : ''}${formatDuration(now - a.since)} · ${a.summary}`,
    }),
    [host, button, now, named]
  );
  const open = useCallback((a: Alert) => onOpen(a.fp), [onOpen]);
  return (
    <AppTable
      place="card"
      aria-label={`${label} alerts`}
      rows={alerts}
      columns={columns}
      phone={phone}
      rowKey={fpOfAlert}
      onRowClick={open}
    />
  );
}

/** A line per whole rack, then a table of the alerts, for a group of many. */
export function AlertRows({
  label,
  racks,
  name,
  named = false,
  ...rows
}: RowsProps & {
  /** What the table is of, for a screen reader: "NodeDown". */
  label: string;
  racks: RackLine[];
  /** The alert that the silence of a rack opens on, null for the one that most of its nodes have. */
  name: string | null;
  /** Whether a row says the name of its alert, where they are of several. */
  named?: boolean;
}) {
  return (
    <>
      {racks.length > 0 && <RackLines racks={racks} name={name} silence={rows.silence} />}
      {rows.alerts.length > 0 && (
        // Under the names of the groups, where the window has room for it.
        <div className="border-t border-(--color-border) min-[1400px]:ps-8">
          <AlertsTable label={label} named={named} {...rows} />
        </div>
      )}
    </>
  );
}
