import { Badge, RelativeTime, StaleBadge } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { Panel } from '../../components/Panel';
import { POWER_LOOKS } from '../../components/powerLooks';
import { SeverityBadge } from '../../components/SeverityBadge';
import { SLURM_LOOKS } from '../../components/slurmLooks';
import { StateBadge } from '../../components/StateBadge';
import type { ProbeResult, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { slurmReasonParts } from './attention';
import type { HostInput } from './production';

const selectNow = (s: Snapshot) => s.now;
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

// How long an alert has fired, in the unit that fits ("12 min", "3 h", "2 d").
function firingFor(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

function Checks({ probes }: { probes: ProbeResult[] }) {
  return probes.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ', '}
      {p.label} (<span className="font-mono">{p.id}</span>)
    </span>
  ));
}

function Row({
  title,
  badge,
  children,
  freshness,
}: {
  title: string;
  badge: ReactNode;
  children: ReactNode;
  freshness?: ReactNode;
}) {
  return (
    <li aria-label={title} className="space-y-1 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{title}</span>
        {badge}
      </div>
      <div className="space-y-0.5 text-sm break-words">{children}</div>
      {freshness}
    </li>
  );
}

const unknownBadge = (
  <Badge intent="neutral" icon={CircleHelp}>
    Unknown
  </Badge>
);

/**
 * One row per system, each with its badge and its reason, under the federated state. A pack row
 * ends with the freshness of its data; Supervision has no read time of its own, its `unknown`
 * state says it.
 */
export function StateCard({ input }: { input: HostInput }) {
  const { detail, alerts, events, sources } = input;
  const { host, supervision } = detail;
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const when = (t: number) => formatWhen(t, now, timeZone);
  const ago = (t: number) => <RelativeTime value={t} now={now} />;

  // A pack that answers has `unknown` for a stale host; one that never answered has no key.
  const stale = (pack: 'operation' | 'slurm') =>
    host.packs[pack] === 'unknown' || sources[pack].asOf === 0;
  const freshness = (pack: 'operation' | 'slurm') => (
    <StaleBadge
      since={sources[pack].asOf === 0 ? null : sources[pack].asOf}
      staleAfter={3 * sources[pack].refresh * 1000}
      now={now}
      timeZone={timeZone}
      tooltip
    />
  );
  const noFresh = (pack: 'operation' | 'slurm', name: string) =>
    sources[pack].asOf === 0
      ? `No data yet from ${name}.`
      : `No fresh data from ${name} since ${when(sources[pack].asOf)}.`;

  // Supervision.
  const failed = supervision.probes.filter((p) => p.ok === false);
  const latchedAt = events.find((e) => e.kind === 'Error')?.ts;
  const supervisionState = host.packs.supervision ?? 'unknown';
  let supervisionFacts: ReactNode;
  if (supervisionState === 'unknown') {
    supervisionFacts = (
      <p>
        {sources.supervision.asOf === 0
          ? 'No data yet from Supervision.'
          : supervision.lastProbe === null
            ? 'Never probed.'
            : `No fresh data from Supervision since ${when(supervision.lastProbe)}.`}
      </p>
    );
  } else {
    supervisionFacts = (
      <>
        {supervision.maintenance !== null && (
          <p>
            In maintenance since {when(supervision.maintenance.since)} by{' '}
            {supervision.maintenance.by}: {supervision.maintenance.reason}
          </p>
        )}
        {host.latched && (
          <p>
            Error latched{latchedAt !== undefined && <> {ago(latchedAt)}</>}
            {failed.length > 0 ? (
              <>
                : <Checks probes={failed} /> failed
              </>
            ) : (
              ' until acknowledged'
            )}
          </p>
        )}
        {supervision.maintenance === null &&
          (supervision.lastProbe === null ? (
            <p>Never probed</p>
          ) : failed.length > 0 ? (
            <p>
              <Checks probes={failed} /> fails at the last pass, {ago(supervision.lastProbe)}
            </p>
          ) : (
            <p>Every probe passed, last pass {ago(supervision.lastProbe)}</p>
          ))}
      </>
    );
  }

  // Slurm.
  const slurm = host.slurm === null ? null : SLURM_LOOKS[host.slurm];
  const slurmStale = stale('slurm');
  const slurmBy = slurmReasonParts(host.slurmReason).by;
  const reason = host.slurmReason.replace(/^\[[^\]]+\]\s*/, '');

  // Alerts.
  const firing = alerts.filter((a) => a.state === 'firing');
  const worst = [...firing].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0];
  const power = POWER_LOOKS[host.power];

  return (
    <Panel title="State">
      <div className="space-y-3">
        <div role="group" aria-label="Federated state" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-(--color-text-secondary)">Federated state</span>
          <StateBadge state={host.fed} />
          {host.hiddenError && (
            <Badge intent="danger" icon={CircleX}>
              Error under maintenance
            </Badge>
          )}
        </div>
        <ul aria-label="States by system" className="divide-y divide-(--color-border)">
          <Row title="Supervision" badge={<StateBadge state={supervisionState} />}>
            {supervisionFacts}
          </Row>
          {host.slurm === null && sources.slurm.asOf !== 0 ? (
            <Row title="Slurm" badge={<Badge>Not a Slurm node</Badge>}>
              <p>This host is not a Slurm node.</p>
            </Row>
          ) : slurmStale || slurm === null ? (
            <Row title="Slurm" badge={unknownBadge} freshness={freshness('slurm')}>
              <p>{noFresh('slurm', 'Slurm')}</p>
            </Row>
          ) : (
            <Row
              title="Slurm"
              badge={
                <Badge intent={slurm.intent} icon={slurm.icon}>
                  {slurm.label}
                </Badge>
              }
              freshness={freshness('slurm')}
            >
              {host.slurm === 'drain' ? (
                <p>
                  Drained{host.slurmReasonAt !== null && <> {ago(host.slurmReasonAt)}</>}
                  {slurmBy !== null && ` by ${slurmBy}`}
                  {reason !== '' && `: ${reason}`}
                </p>
              ) : host.slurm === 'down' ? (
                <p>
                  Down{host.slurmReasonAt !== null && ` since ${when(host.slurmReasonAt)}`}
                  {reason !== '' && `: ${reason}`}
                </p>
              ) : (
                <p>{slurm.text}</p>
              )}
              {host.partitions.length > 0 && <p>Partitions: {host.partitions.join(', ')}</p>}
            </Row>
          )}
          {stale('operation') ? (
            <Row title="Power" badge={unknownBadge} freshness={freshness('operation')}>
              <p>{noFresh('operation', 'Operation')}</p>
            </Row>
          ) : (
            <Row
              title="Power"
              badge={
                <Badge intent={power.intent} icon={power.icon}>
                  {power.label}
                </Badge>
              }
              freshness={freshness('operation')}
            >
              <p>{power.text}</p>
            </Row>
          )}
          <Row
            title="Alerts"
            badge={
              worst === undefined ? (
                <Badge intent="success" icon={CircleCheck}>
                  None firing
                </Badge>
              ) : (
                <SeverityBadge severity={worst.severity} />
              )
            }
          >
            {firing.map((a) => (
              <p key={a.fp}>
                {a.name}, {firingFor(a.since, now)}
              </p>
            ))}
          </Row>
        </ul>
      </div>
    </Panel>
  );
}
