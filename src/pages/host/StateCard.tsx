import { Badge, RelativeTime, StaleBadge } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { STALE_LABELS } from '../../components/staleLabels';
import { Panel } from '../../components/Panel';
import { POWER_LOOKS } from '../../components/powerLooks';
import { SeverityBadge } from '../../components/SeverityBadge';
import { SLURM_LOOKS } from '../../components/slurmLooks';
import { StateBadge } from '../../components/StateBadge';
import type { ProbeResult, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import {
  firingFor,
  isStale,
  latchedAt,
  SEVERITY_RANK,
  slurmReasonParts,
} from './attention';
import { inMaintenance, type HostInput } from './production';

const selectNow = (s: Snapshot) => s.now;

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
  children?: ReactNode;
  freshness?: ReactNode;
}) {
  const id = useId();
  return (
    <li aria-labelledby={id} className="space-y-1 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span id={id} className="text-sm font-semibold">
          {title}
        </span>
        {badge}
      </div>
      {children !== undefined && (
        <div className="space-y-0.5 text-sm break-words">{children}</div>
      )}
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

  const stale = (pack: 'operation' | 'slurm') => isStale(input, pack);
  const freshness = (pack: 'operation' | 'slurm') => (
    <StaleBadge
      since={sources[pack].asOf === 0 ? null : sources[pack].asOf}
      staleAfter={3 * sources[pack].refresh * 1000}
      now={now}
      timeZone={timeZone}
      tooltip
      labels={STALE_LABELS}
    />
  );
  const noFresh = (pack: 'operation' | 'slurm', name: string) =>
    sources[pack].asOf === 0
      ? `No data yet from ${name}`
      : `No fresh data from ${name} since ${when(sources[pack].asOf)}`;

  // Supervision.
  const failed = supervision.probes.filter((p) => p.ok === false);
  const latchedSince = latchedAt(events);
  const supervisionState = host.packs.supervision ?? 'unknown';
  let supervisionFacts: ReactNode;
  if (supervisionState === 'unknown') {
    // As the band says it: never probed, or the time of the last pass.
    supervisionFacts = (
      <p>
        {supervision.lastProbe === null
          ? 'Never probed'
          : `No fresh data, last pass at ${when(supervision.lastProbe)}`}
      </p>
    );
  } else {
    supervisionFacts = (
      <>
        {inMaintenance(host) && supervision.maintenance !== null && (
          <p>
            In maintenance since {when(supervision.maintenance.since)} by{' '}
            {supervision.maintenance.by}: {supervision.maintenance.reason}
          </p>
        )}
        {host.latched && (
          <p>
            Error latched{latchedSince !== null && <> {ago(latchedSince)}</>}
            {failed.length > 0 && (
              <>
                : <Checks probes={failed} /> failed
              </>
            )}
          </p>
        )}
        {!inMaintenance(host) &&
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
  const { by: slurmBy, reason } = slurmReasonParts(host.slurmReason);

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
          {slurmStale ? (
            <Row title="Slurm" badge={unknownBadge} freshness={freshness('slurm')}>
              <p>{noFresh('slurm', 'Slurm')}</p>
            </Row>
          ) : slurm === null ? (
            <Row title="Slurm" badge={<Badge>Not a Slurm node</Badge>} />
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
