import { Badge, Card, RelativeTime } from '@sckyzo/cosmos-react';
import { Bell, Cpu, Info, Power, ShieldCheck, type LucideIcon } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { SLURM_LOOKS } from '../../components/slurmLooks';
import type { Alert, HostDetail, PowerState, Snapshot } from '../../data/model';
import { freshness } from '../../components/freshness';

// What each power state says under its badge; the badge itself is NodeStateBadge's.
const POWER: Record<PowerState, { state: string; text: string }> = {
  on: { state: 'ok', text: 'The BMC answers, the host is powered on' },
  off: { state: 'off', text: 'The BMC answers, the host is powered off' },
  bmc: { state: 'error', text: 'The BMC does not answer' },
  unknown: { state: 'unknown', text: 'No answer of the Operation pack' },
};

// The alerts layer has no state for an info alert: its badge stays the blue Info one.
const alertBadge = (severity: Alert['severity']) =>
  severity === 'info' ? (
    <Badge intent="info" icon={Info}>
      Info
    </Badge>
  ) : (
    <NodeStateBadge layer="alerts" state={severity === 'critical' ? 'error' : 'warning'} />
  );

const RANK: Record<Alert['severity'], number> = { critical: 0, warning: 1, info: 2 };

function Tile({
  title,
  icon: Icon,
  asOf,
  now,
  badge,
  children,
}: {
  title: string;
  icon: LucideIcon;
  asOf?: number;
  now: number;
  badge: ReactNode;
  children: ReactNode;
}) {
  return (
    <li>
      <Card padding="sm" className="h-full">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
          <span className="flex items-center gap-2">
            <Icon aria-hidden className="size-4 text-(--color-text-secondary)" />
            {title}
          </span>
          {asOf !== undefined && (
            <span className="text-xs font-normal whitespace-nowrap text-(--color-text-secondary)">
              <RelativeTime value={asOf} now={now} />
            </span>
          )}
          <span className="ms-auto">{badge}</span>
        </div>
        <p className="mt-2 text-sm break-words">{children}</p>
      </Card>
    </li>
  );
}

// The text of the Supervision tile: maintenance first, then what the last pass found.
function supervisionText({ host, supervision }: HostDetail): ReactNode {
  const { maintenance, lastProbe, probes } = supervision;
  if (maintenance !== null) {
    return (
      <>
        {maintenance.reason} (by {maintenance.by})
        {host.latched && '. Error latched until acknowledged.'}
      </>
    );
  }
  if (lastProbe === null) return 'Never probed';
  const failed = probes.filter((p) => p.ok === false);
  if (failed.length > 0) {
    return (
      <>
        failed:{' '}
        {failed.map((p, i) => (
          <Fragment key={p.id}>
            {i > 0 && ', '}
            {p.label} (<span className="font-mono">{p.id}</span>)
          </Fragment>
        ))}
      </>
    );
  }
  return host.latched ? 'Error latched until acknowledged' : 'Every probe passed';
}

/**
 * What each source says of the host: Supervision, Operation, Slurm and Alertmanager (`alerts` are
 * the ones firing on it).
 */
export function HostStates({
  detail,
  alerts,
  sources,
  now,
}: {
  detail: HostDetail;
  alerts: Alert[];
  sources: Snapshot['sources'];
  now: number;
}) {
  const { host, supervision } = detail;
  const stale = (id: 'operation' | 'slurm') => {
    const state = freshness(sources[id], now);
    return state === 'ok' ? null : (
      <Badge intent={state === 'none' ? 'neutral' : 'warning'} appearance="outline">
        {state === 'none' ? 'No data' : 'Stale'}
      </Badge>
    );
  };
  const power = POWER[host.power];
  const slurm = host.slurm === null ? null : SLURM_LOOKS[host.slurm];
  const worst = [...alerts].sort((a, b) => RANK[a.severity] - RANK[b.severity])[0];
  return (
    <ul
      aria-label="States by source"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <Tile
        title="Supervision"
        icon={ShieldCheck}
        asOf={supervision.lastProbe ?? undefined}
        now={now}
        badge={<NodeStateBadge layer="sup" state={host.packs.supervision ?? 'unknown'} />}
      >
        {supervisionText(detail)}
      </Tile>
      <Tile
        title="Operation"
        icon={Power}
        asOf={sources.operation.asOf}
        now={now}
        badge={stale('operation') ?? <NodeStateBadge layer="power" state={power.state} />}
      >
        {power.text}
      </Tile>
      <Tile
        title="Slurm"
        icon={Cpu}
        asOf={slurm === null ? undefined : sources.slurm.asOf}
        now={now}
        badge={
          slurm === null ? (
            <NodeStateBadge layer="slurm" state="none" />
          ) : (
            (stale('slurm') ?? <NodeStateBadge layer="slurm" state={host.slurm!} />)
          )
        }
      >
        {slurm === null ? '—' : slurm.text}
      </Tile>
      <Tile
        title="Alerts"
        icon={Bell}
        now={now}
        badge={
          worst === undefined ? (
            <NodeStateBadge layer="alerts" state="none" label="None firing" />
          ) : (
            alertBadge(worst.severity)
          )
        }
      >
        {worst === undefined
          ? 'Alertmanager has nothing on this host'
          : alerts.map((a) => a.name).join(', ')}
      </Tile>
    </ul>
  );
}
