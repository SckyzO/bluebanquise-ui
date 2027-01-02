import {
  Badge,
  Button,
  DateTime,
  DescriptionList,
  EmptyState,
  Link,
  RelativeTime,
} from '@sckyzo/cosmos-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusHeading, focusIsLost } from '../../app/focus';
import { alertmanagerAlertUrl } from '../../app/links';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { AppDrawer, DrawerSection } from '../../components/AppDrawer';
import { AlertStateBadge } from '../../components/AlertStateBadge';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { NoDataYet } from '../../components/NoDataYet';
import { SeverityBadge } from '../../components/SeverityBadge';
import { useConfig } from '../../config';
import { factText, knownFacts, type InventoryFact } from '../../data/inventoryFacts';
import type { Alert, Host } from '../../data/model';
import { hasSlurm } from '../../data/packs';
import {
  selectAlerts,
  selectHosts,
  selectNow,
  selectReads,
  selectUnreached,
  useSnapshot,
} from '../../data/source';
import { alertTitle } from './alertTitle';
import { alertsFilteredOn } from './filterParams';
import { relatedAlerts, type RelatedLabel } from './related';
import { unanswered } from './unanswered';
import { SILENCE_HOURS, useAlertActions } from './useAlertActions';

const SECTION_TITLES: Record<RelatedLabel, string> = {
  rack: 'Same rack',
  group: 'Same function group',
  hw: 'Same hardware group',
  partition: 'Same partition',
  name: 'Same alert on other hosts',
};

function Labels({
  alert,
  host,
  known,
  canOpen,
}: {
  alert: Alert;
  host: Host | undefined;
  known: ReadonlySet<InventoryFact>;
  canOpen: boolean;
}) {
  const fact = (name: InventoryFact) =>
    (host === undefined ? null : factText(host, name, known)) ?? undefined;
  // The labels Alertmanager holds, then the inventory facts of the host: two lists, as they are two things.
  const labels: [string, string | undefined][] = [
    ['alertname', alert.name],
    ['severity', alert.labels.severity],
    ['host', (host === undefined ? null : alert.host) ?? alert.labels.host],
    ['rack', alert.labels.rack ?? fact('rack')],
  ];
  // With no host of the host list to say what it is about, every label it has.
  if (host === undefined) {
    const given = new Set(labels.map(([name]) => name));
    const others = Object.entries(alert.labels).filter(([name]) => !given.has(name));
    labels.push(...others.sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  const facts: [string, string | undefined][] = [
    ['Function group', host?.group],
    ['Hardware group', fact('hw')],
    ['OS group', fact('os')],
    [
      'Partitions',
      host === undefined || host.partitions.length === 0 ? undefined : host.partitions.join(', '),
    ],
  ];
  const list = (title: string, rows: [string, string | undefined][]) =>
    rows.every(([, value]) => value === undefined) ? null : (
      <DrawerSection title={title}>
        <DescriptionList compact>
          {rows.map(([name, value]) =>
            value === undefined ? null : (
              <DescriptionList.Item key={name} label={name} mono>
                {name === 'host' && host !== undefined && canOpen ? (
                  <Link href={`/hosts/${host.name}`}>{value}</Link>
                ) : (
                  value
                )}
              </DescriptionList.Item>
            )
          )}
        </DescriptionList>
      </DrawerSection>
    );
  return (
    <div className="flex flex-col gap-4">
      {list('Labels', labels)}
      {list('Host', facts)}
    </div>
  );
}

/**
 * Whether two alerts are one, pending then firing or the reverse: Alertmanager has the labels of
 * Prometheus and its external ones. Two alerts of one name and one host differ by a label.
 */
function isSameAlert(a: Alert, b: Alert): boolean {
  const within = (some: Alert, all: Alert) =>
    Object.entries(some.labels).every(([name, value]) => all.labels[name] === value);
  return a.name === b.name && (within(a, b) || within(b, a));
}

/**
 * One alert in a drawer: what it says, its labels, the silences and the host's page for an
 * operator, the links and the alerts that share a label with it. An alert that no longer exists, or
 * that resolves while the drawer is open, gives a drawer that says so, and so
 * does one that fires without reaching Alertmanager.
 */
export function AlertDetail({
  fp,
  subject,
  onClose,
  onOpen,
  onRename,
}: {
  fp: string;
  /** Changes with the alert, not with its fingerprint alone. */
  subject: number;
  onClose: () => void;
  /** A related alert was clicked. */
  onOpen: (fp: string) => void;
  /** The open alert came back under another fingerprint (pending turned to firing). */
  onRename: (fp: string) => void;
}) {
  const alerts = useSnapshot(selectAlerts);
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const unreached = useSnapshot(selectUnreached);
  const { links, hosts: rules } = useConfig();
  const { canRead, canSilence } = useRole();
  const slurmInstalled = useSnapshot(hasSlurm);
  const actions = useAlertActions();
  const timeZone = useTimeZone();
  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const known = useMemo(() => knownFacts(hosts), [hosts]);
  // A pending alert has its labels as `fp`, a firing one the Alertmanager fingerprint: when the
  // `fp` is gone, the alert is the one it became, unless several can be it. What another address
  // showed says nothing of this one.
  const [last, setLast] = useState<Alert | null>(null);
  const byFp = alerts.find((a) => a.fp === fp);
  if (byFp !== undefined && byFp !== last) setLast(byFp);
  const seen = last?.fp === fp ? last : null;
  const successors =
    byFp !== undefined || seen === null ? [] : alerts.filter((a) => isSameAlert(a, seen));
  const alert = byFp ?? (successors.length === 1 ? successors[0] : undefined);
  const renamed = alert !== undefined && alert.fp !== fp ? alert.fp : null;
  useEffect(() => {
    if (renamed !== null) onRename(renamed);
  }, [renamed, onRename]);
  const sections = useMemo(
    () => (alert === undefined ? [] : relatedAlerts(alert, alerts, byName)),
    [alert, alerts, byName]
  );

  // An alert that ends under the drawer takes what had the focus with it: the title has it then.
  const heading = useRef<HTMLHeadingElement>(null);
  const isOver = alert === undefined;
  useLayoutEffect(() => {
    if (isOver && focusIsLost()) focusHeading(heading.current);
  }, [isOver]);

  if (alert === undefined) {
    // An alert that was never shown may still come with the answers.
    const waiting =
      seen === null ? unanswered({ state: 'all' }, reads, 0, canRead, slurmInstalled) : null;
    const lost = unreached.some((a) => a.name === seen?.name && a.host === seen.host);
    return (
      <AppDrawer title="Alert" headingRef={heading} subject={subject} onClose={onClose}>
        {waiting === null ? (
          <EmptyState
            title={lost ? 'Not in Alertmanager' : 'This alert is over'}
            description={
              lost
                ? 'This alert fires in Prometheus and has not reached Alertmanager'
                : 'This alert is no longer active'
            }
          />
        ) : (
          <NoDataYet waiting={waiting} />
        )}
      </AppDrawer>
    );
  }

  const host = alert.host === null ? undefined : byName.get(alert.host);
  return (
    <AppDrawer
      title={alertTitle(alert, rules)}
      headingRef={heading}
      description={alert.summary}
      subject={subject}
      onClose={onClose}
      actions={
        canSilence && (
          <>
            {alert.host !== null && (
              <Button
                variant="secondary"
                icon={ACTION_ICONS.silence}
                onClick={() => actions.silenceHost(alert.host!)}
              >
                Silence host {SILENCE_HOURS} h
              </Button>
            )}
            <Button
              variant="primary"
              icon={ACTION_ICONS.silence}
              disabled={alert.state === 'silenced'}
              onClick={() => actions.silence(alert)}
            >
              Silence this alert {SILENCE_HOURS} h
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={alert.severity} />
          <AlertStateBadge state={alert.state} />
          <div className="ms-auto">
            <ExternalLinkButton
              label="Alertmanager"
              url={alertmanagerAlertUrl(links, alert, rules)}
            />
          </div>
        </div>
        <p className="text-sm text-(--color-text-secondary)">
          Since{' '}
          <DateTime
            value={alert.since}
            timeZone={timeZone}
            hour12={false}
            showZone={timeZone === 'UTC'}
          />{' '}
          (
          <RelativeTime value={alert.since} now={now} />)
        </p>
      </div>

      <Labels alert={alert} host={host} known={known} canOpen={canRead} />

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
                  onClick={() => onOpen(a.fp)}
                  className="focus-visible:focus-indicator flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded px-2 py-1 text-start text-sm hover:bg-(--color-bg-elevated)"
                >
                  <span className="sr-only">{alertTitle(a, rules)}: </span>
                  <span className="font-mono">{a.host ?? '—'}</span>
                  <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  <span className="text-xs text-(--color-text-secondary)">
                    <RelativeTime value={a.since} now={now} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Link href={alertsFilteredOn(s.label, s.value)} variant="underline" className="text-sm">
            Show all
            <span className="sr-only">
              {' '}
              {s.all} alerts of {s.value}
            </span>
          </Link>
        </section>
      ))}
    </AppDrawer>
  );
}
