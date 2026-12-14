import { Badge, Button, EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { BellOff, ChevronRight, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AlertStateBadge } from '../../components/AlertStateBadge';
import { Panel } from '../../components/Panel';
import { SeverityBadge } from '../../components/SeverityBadge';
import type { Alert } from '../../data/model';
import { alertKey, type AlertGroup } from './groups';
import { SILENCE_HOURS } from './useAlertActions';

/** Silencing one alert, or every alert of a host: both for `SILENCE_HOURS`. */
interface SilenceHandlers {
  alert: (a: Alert) => void;
  host: (host: string) => void;
}

function GroupRows({
  alerts,
  now,
  silence,
  onOpen,
}: {
  alerts: Alert[];
  now: number;
  silence: SilenceHandlers | null;
  onOpen: (fp: string) => void;
}) {
  return (
    <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
      {alerts.map((a) => (
        <li
          key={alertKey(a)}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 ps-12 text-sm"
        >
          <span className="w-20 shrink-0 font-mono">
            {a.host === null ? (
              '—'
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
            <span className="sr-only">
              {a.name} on {a.host ?? 'all hosts'}:{' '}
            </span>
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
                aria-label={`Silence ${a.name} on ${a.host ?? 'all hosts'} for ${SILENCE_HOURS} h`}
                onClick={() => silence.alert(a)}
              >
                Silence {SILENCE_HOURS} h
              </Button>
              {a.host !== null && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={VolumeX}
                  aria-label={`Silence every alert of ${a.host} for ${SILENCE_HOURS} h`}
                  onClick={() => silence.host(a.host!)}
                >
                  Silence host {SILENCE_HOURS} h
                </Button>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The alerts by alertname, each group foldable. The first one starts open; a choice of the user
 * (open or folded) is kept for the group while it exists. `silence` is null for a role that
 * cannot act: the rows then have no silence button. A click on a row calls `onOpen` with its
 * fingerprint.
 */
export function AlertGroups({
  groups,
  now,
  total,
  silence,
  onOpen,
}: {
  groups: AlertGroup[];
  now: number;
  total: number;
  silence: SilenceHandlers | null;
  onOpen: (fp: string) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  return (
    <Panel
      title="Alerts"
      sub={`${total} alert${total === 1 ? '' : 's'} in ${groups.length} group${groups.length === 1 ? '' : 's'}, grouped by alertname`}
      flush
    >
      {groups.length === 0 ? (
        <EmptyState
          compact
          icon={BellOff}
          title="No alert matches"
          description="Change the filters above."
        />
      ) : (
        <ul>
          {groups.map((g, i) => {
            const open = chosen[g.name] ?? i === 0;
            return (
              <li key={g.name} className="border-t border-(--color-border) first:border-t-0">
                <button
                  type="button"
                  aria-expanded={open}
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
                      ? `${g.firing} firing${g.hosts === '' ? '' : ` · ${g.hosts}`}`
                      : g.alerts[0]!.summary}
                  </span>
                  {g.racks.map((rack) => (
                    <Badge key={rack} size="sm" className="font-mono">
                      rack={rack}
                    </Badge>
                  ))}
                </button>
                {open && (
                  <GroupRows alerts={g.alerts} now={now} silence={silence} onOpen={onOpen} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
