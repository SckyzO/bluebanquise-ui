import { Badge, Button, DateTime, Drawer, RelativeTime } from '@sckyzo/cosmos-react';
import { VolumeX } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { alertmanagerAlertUrl } from '../../app/links';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { AlertStateBadge } from '../../components/AlertStateBadge';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { SeverityBadge } from '../../components/SeverityBadge';
import { useConfig } from '../../config';
import type { Alert, Host, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { relatedAlerts, type RelatedLabel } from './related';
import { SILENCE_HOURS, useAlertActions } from './useAlertActions';

const selectAlerts = (s: Snapshot) => s.alerts;
const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

const SECTION_TITLES: Record<RelatedLabel, string> = {
  rack: 'Same rack',
  group: 'Same function group',
  hw: 'Same hardware group',
  partition: 'Same partition',
  name: 'Same alert on other hosts',
};

function Labels({ alert, host }: { alert: Alert; host: Host | undefined }) {
  const rows: [string, string | undefined][] = [
    ['alertname', alert.name],
    ['severity', alert.severity],
    ['host', alert.host ?? undefined],
    ['rack', alert.rack ?? host?.rack],
    ['fn_ group', host?.group],
    ['hw_ group', host?.hw],
    ['os_ group', host?.os],
    [
      'partitions',
      host === undefined || host.partitions.length === 0 ? undefined : host.partitions.join(', '),
    ],
  ];
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([name, value]) =>
        value === undefined ? null : (
          <div key={name} className="contents">
            <dt className="text-(--color-text-secondary)">{name}</dt>
            <dd className="font-mono break-all">{value}</dd>
          </div>
        )
      )}
    </dl>
  );
}

/**
 * One alert in a drawer: what it says, its labels, the actions (operator only), the links and the
 * alerts that share a label with it. An alert that no longer exists, or that resolves while the
 * drawer is open, gives a drawer that says so with a Close button.
 */
export function AlertDetail({
  fp,
  onClose,
  onOpen,
}: {
  fp: string;
  onClose: () => void;
  onOpen: (fp: string) => void;
}) {
  const alerts = useSnapshot(selectAlerts);
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const { links } = useConfig();
  const { canAct } = useRole();
  const actions = useAlertActions();
  const timeZone = useTimeZone();
  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const alert = alerts.find((a) => a.fp === fp);
  const sections = useMemo(
    () => (alert === undefined ? [] : relatedAlerts(alert, alerts, byName)),
    [alert, alerts, byName]
  );

  if (alert === undefined) {
    return (
      <Drawer open onClose={onClose} ariaLabel="Alert">
        <Drawer.Header title="Alert" onClose={onClose} />
        <Drawer.Body>
          <div className="flex flex-col items-start gap-4">
            <p>This alert is no longer active</p>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </Drawer.Body>
      </Drawer>
    );
  }

  const host = alert.host === null ? undefined : byName.get(alert.host);
  return (
    <Drawer open onClose={onClose}>
      <Drawer.Header title={`${alert.name} on ${alert.host ?? 'all hosts'}`} onClose={onClose} />
      <Drawer.Body>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={alert.severity} />
              <AlertStateBadge state={alert.state} />
            </div>
            <p>{alert.summary}</p>
            <p className="text-sm text-(--color-text-secondary)">
              Since <DateTime value={alert.since} timeZone={timeZone} /> (
              <RelativeTime value={alert.since} now={now} />)
            </p>
          </div>

          <Labels alert={alert} host={host} />

          <div className="flex flex-wrap items-center gap-2">
            {canAct && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={VolumeX}
                  disabled={alert.state === 'silenced'}
                  aria-label={`Silence this alert for ${SILENCE_HOURS} h`}
                  onClick={() => actions.silence(alert)}
                >
                  Silence this alert {SILENCE_HOURS} h
                </Button>
                {alert.host !== null && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={VolumeX}
                    aria-label={`Silence ${alert.host} for ${SILENCE_HOURS} h`}
                    onClick={() => actions.silenceHost(alert.host!)}
                  >
                    Silence host {SILENCE_HOURS} h
                  </Button>
                )}
              </>
            )}
            {canAct && alert.host !== null && (
              <Link to={`/hosts/${alert.host}`} className="text-sm underline underline-offset-2">
                {alert.host}
              </Link>
            )}
            <ExternalLinkButton
              label="Alertmanager"
              url={alertmanagerAlertUrl(links, alert.name, alert.host)}
            />
          </div>

          {sections.map((s) => (
            <section
              key={`${s.label}:${s.value}`}
              aria-label={`${SECTION_TITLES[s.label]}: ${s.value}`}
              className="flex flex-col gap-2"
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                {SECTION_TITLES[s.label]}
                <span className="font-mono font-normal">{s.value}</span>
                <Badge size="sm">{s.total}</Badge>
              </h3>
              <ul className="flex flex-col">
                {s.alerts.map((a) => (
                  <li key={a.fp}>
                    <button
                      type="button"
                      aria-label={`${a.name} on ${a.host ?? 'all hosts'}`}
                      onClick={() => onOpen(a.fp)}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded px-2 py-1 text-start text-sm hover:bg-(--color-bg-elevated)"
                    >
                      <span className="font-mono">{a.host ?? '—'}</span>
                      <span className="min-w-0 flex-1 truncate">{a.name}</span>
                      <span className="text-xs text-(--color-text-secondary)">
                        <RelativeTime value={a.since} now={now} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Drawer.Body>
    </Drawer>
  );
}
