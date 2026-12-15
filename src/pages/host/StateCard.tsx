import { Badge, RelativeTime, StaleBadge } from '@sckyzo/cosmos-react';
import { Bell, CircleX, Cpu, Layers, Power, Shield, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { POWER_LOOKS } from '../../components/powerLooks';
import { SeverityBadge } from '../../components/SeverityBadge';
import { SLURM_LOOKS } from '../../components/slurmLooks';
import { STALE_LABELS } from '../../components/staleLabels';
import type { ProbeResult, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { firingFor, SEVERITY_RANK } from './attention';
import {
  dataAt,
  inMaintenance,
  isStale,
  latchedAt,
  noFreshData,
  slurmReasonParts,
  type HostInput,
} from './production';
import { SideCard } from './SideCard';

const selectNow = (s: Snapshot) => s.now;

// A row as the mockup draws it: the system's icon, its name and its badge on the first line, its
// facts under the name, running under the badge too, as the right column is narrow.
const ROW = 'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2';
const ICON = 'mt-0.5 size-4 text-(--color-text-muted)';
const LINES = 'col-span-2 col-start-2 text-xs text-(--color-text-secondary)';

function Checks({ probes }: { probes: ProbeResult[] }) {
  return probes.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ', '}
      {p.label} (<span className="font-mono">{p.id}</span>)
    </span>
  ));
}

/**
 * A fact on one line. CSS cuts it with an ellipsis; its full text stays in the DOM, and the title
 * gives it to the mouse.
 */
function Line({ children }: { children: ReactNode }) {
  const line = useRef<HTMLParagraphElement>(null);
  // The fact holds times that move: the title takes the text of each render.
  useLayoutEffect(() => {
    line.current!.title = line.current!.textContent ?? '';
  });
  return (
    <p ref={line} className="truncate">
      {children}
    </p>
  );
}

/**
 * A system's row. A pack row's `freshness` follows the name, on the badge's line: at the end of
 * the reason, it would leave the reason a third of the narrow column.
 */
function Row({
  icon: Icon,
  title,
  badge,
  freshness,
  children,
}: {
  icon: LucideIcon;
  title: string;
  badge: ReactNode;
  freshness?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <li aria-labelledby={id} className={`${ROW} py-row-6`}>
      <Icon aria-hidden className={ICON} />
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span id={id} className="text-sm">
          {title}
        </span>
        {freshness}
      </div>
      {badge}
      {children !== undefined && <div className={LINES}>{children}</div>}
    </li>
  );
}

/**
 * One row per system, each with its badge and its reason, under the federated state. Each state
 * is a NodeStateBadge, drawn as the map draws it. A pack row names the freshness of its data;
 * Supervision has no read time of its own, its `unknown` state says it.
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
      since={dataAt(input, pack)}
      staleAfter={3 * sources[pack].refresh * 1000}
      now={now}
      timeZone={timeZone}
      tooltip
      labels={STALE_LABELS}
    />
  );
  const noFresh = (pack: 'supervision' | 'operation' | 'slurm') =>
    noFreshData(pack, dataAt(input, pack), when);

  // Supervision.
  const failed = supervision.probes.filter((p) => p.ok === false);
  const latchedSince = latchedAt(events);
  const supervisionState = isStale(input, 'supervision')
    ? 'unknown'
    : (host.packs.supervision ?? 'unknown');
  let supervisionFacts: ReactNode;
  if (supervisionState === 'unknown') {
    // As the band and the pill say it: never probed, or the time of the last pass.
    supervisionFacts = <Line>{noFresh('supervision')}</Line>;
  } else {
    supervisionFacts = (
      <>
        {inMaintenance(host) && supervision.maintenance !== null && (
          <Line>
            In maintenance since {when(supervision.maintenance.since)} by{' '}
            {supervision.maintenance.by}: {supervision.maintenance.reason}
          </Line>
        )}
        {host.latched && (
          <Line>
            Error latched{latchedSince !== null && <> {ago(latchedSince)}</>}
            {failed.length > 0 && (
              <>
                : <Checks probes={failed} /> failed
              </>
            )}
          </Line>
        )}
        {!inMaintenance(host) &&
          (supervision.lastProbe === null ? (
            <Line>Never probed</Line>
          ) : failed.length > 0 ? (
            <Line>
              <Checks probes={failed} /> fails at the last pass, {ago(supervision.lastProbe)}
            </Line>
          ) : (
            <Line>Every probe passed, last pass {ago(supervision.lastProbe)}</Line>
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
  const worst = [...firing].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
  )[0];
  const power = POWER_LOOKS[host.power];

  return (
    <SideCard title="State">
      <div className="divide-y divide-gray-100 dark:divide-white/5">
        <div role="group" aria-label="Federated state" className={`${ROW} pb-row-6`}>
          <Layers aria-hidden className={ICON} />
          <span className="text-sm">Federated state</span>
          <NodeStateBadge layer="fed" state={host.fed} />
          {host.hiddenError && (
            <p className={LINES}>
              <Badge intent="danger" icon={CircleX}>
                Error under maintenance
              </Badge>
            </p>
          )}
        </div>
        <ul aria-label="States by system" className="divide-y divide-gray-100 dark:divide-white/5">
          <Row
            icon={Shield}
            title="Supervision"
            badge={<NodeStateBadge layer="sup" state={supervisionState} />}
          >
            {supervisionFacts}
          </Row>
          {slurmStale ? (
            <Row
              icon={Cpu}
              title="Slurm"
              badge={<NodeStateBadge layer="slurm" state="unknown" />}
              freshness={freshness('slurm')}
            >
              <Line>{noFresh('slurm')}</Line>
            </Row>
          ) : slurm === null ? (
            <Row icon={Cpu} title="Slurm" badge={<NodeStateBadge layer="slurm" state="none" />} />
          ) : (
            <Row
              icon={Cpu}
              title="Slurm"
              badge={<NodeStateBadge layer="slurm" state={host.slurm!} />}
              freshness={freshness('slurm')}
            >
              <Line>
                {host.slurm === 'drain' ? (
                  <>
                    Drained{host.slurmReasonAt !== null && <> {ago(host.slurmReasonAt)}</>}
                    {slurmBy !== null && ` by ${slurmBy}`}
                    {reason !== '' && `: ${reason}`}
                  </>
                ) : host.slurm === 'down' ? (
                  <>
                    Down{host.slurmReasonAt !== null && ` since ${when(host.slurmReasonAt)}`}
                    {reason !== '' && `: ${reason}`}
                  </>
                ) : (
                  slurm.text
                )}
              </Line>
              {host.partitions.length > 0 && <Line>Partitions: {host.partitions.join(', ')}</Line>}
            </Row>
          )}
          <Row
            icon={Power}
            title="Power"
            badge={
              <NodeStateBadge layer="power" state={stale('operation') ? 'unknown' : power.state} />
            }
            freshness={freshness('operation')}
          >
            <Line>{stale('operation') ? noFresh('operation') : power.text}</Line>
          </Row>
          <Row
            icon={Bell}
            title="Alerts"
            badge={
              worst === undefined ? (
                <NodeStateBadge layer="alerts" state="none" label="None firing" />
              ) : worst.severity === 'info' ? (
                // The alerts layer has no state for an info alert: it keeps its blue Info badge.
                <SeverityBadge severity="info" />
              ) : (
                <NodeStateBadge
                  layer="alerts"
                  state={worst.severity === 'critical' ? 'error' : 'warning'}
                />
              )
            }
          >
            {firing.map((a) => (
              <Line key={a.fp}>
                {a.name}, {firingFor(a.since, now)}
              </Line>
            ))}
          </Row>
        </ul>
      </div>
    </SideCard>
  );
}
