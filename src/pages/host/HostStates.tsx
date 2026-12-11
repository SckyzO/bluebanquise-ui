import { Badge, Card, RelativeTime, type Intent } from '@sckyzo/cosmos-react';
import {
  Bell,
  CircleCheck,
  CircleHelp,
  CircleX,
  Cpu,
  Info,
  Power,
  PowerOff,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { StateBadge } from '../../components/StateBadge';
import type { Alert, HostDetail, PowerState, Snapshot, SlurmState } from '../../data/model';
import { isStale } from '../../data/rules';

type Look = { label: string; intent: Intent; icon: LucideIcon };

// Status is never color alone: every state has its word and its icon.
const POWER: Record<PowerState, Look & { text: string }> = {
  on: {
    label: 'On',
    intent: 'success',
    icon: Power,
    text: 'The BMC answers, the host is powered on',
  },
  off: {
    label: 'Off',
    intent: 'neutral',
    icon: PowerOff,
    text: 'The BMC answers, the host is powered off',
  },
  bmc: { label: 'BMC error', intent: 'danger', icon: CircleX, text: 'The BMC does not answer' },
  unknown: {
    label: 'Unknown',
    intent: 'neutral',
    icon: CircleHelp,
    text: 'No answer of the Operation pack',
  },
};

const SLURM: Record<SlurmState, Look & { text: string }> = {
  idle: { label: 'Idle', intent: 'success', icon: CircleCheck, text: 'Idle, ready for jobs' },
  mix: { label: 'Mixed', intent: 'brand', icon: Cpu, text: 'Some CPUs run jobs' },
  alloc: { label: 'Allocated', intent: 'brand', icon: Cpu, text: 'Every CPU runs jobs' },
  drain: {
    label: 'Drained',
    intent: 'warning',
    icon: TriangleAlert,
    text: 'Out of production: no new job starts',
  },
  down: { label: 'Down', intent: 'danger', icon: CircleX, text: 'Down and not responding' },
};

const SEVERITY: Record<Alert['severity'], Look> = {
  critical: { label: 'Critical', intent: 'danger', icon: CircleX },
  warning: { label: 'Warning', intent: 'warning', icon: TriangleAlert },
  info: { label: 'Info', intent: 'info', icon: Info },
};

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
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Icon aria-hidden className="size-4 text-(--color-text-secondary)" />
          {title}
          {asOf !== undefined && (
            <span className="text-xs font-normal text-(--color-text-secondary)">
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

const lookBadge = ({ label, intent, icon }: Look) => (
  <Badge intent={intent} icon={icon}>
    {label}
  </Badge>
);

// The text of the Supervision tile: maintenance first, then what the last pass found.
function supervisionText({ host, supervision }: HostDetail): ReactNode {
  const { maintenance, lastProbe, probes } = supervision;
  if (maintenance !== null) {
    return (
      <>
        {maintenance.reason} · {maintenance.by}
        {host.latched && ' · error latched until acknowledged'}
      </>
    );
  }
  if (lastProbe === null) return 'Never probed';
  const failed = probes.filter((p) => p.ok === false);
  if (failed.length > 0) {
    return (
      <>
        failed: <span className="font-mono">{failed.map((p) => p.name).join(', ')}</span>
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
  const stale = (id: 'operation' | 'slurm') =>
    isStale(sources[id].asOf, sources[id].refresh, now) ? (
      <Badge intent="warning" appearance="outline">
        Stale
      </Badge>
    ) : null;
  const power = POWER[host.power];
  const slurm = host.slurm === null ? null : SLURM[host.slurm];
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
        badge={<StateBadge state={host.packs.supervision ?? 'unknown'} />}
      >
        {supervisionText(detail)}
      </Tile>
      <Tile
        title="Operation"
        icon={Power}
        asOf={sources.operation.asOf}
        now={now}
        badge={stale('operation') ?? lookBadge(power)}
      >
        {power.text}
      </Tile>
      <Tile
        title="Slurm"
        icon={Cpu}
        asOf={slurm === null ? undefined : sources.slurm.asOf}
        now={now}
        badge={
          slurm === null ? <Badge>Not a Slurm node</Badge> : (stale('slurm') ?? lookBadge(slurm))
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
            <Badge intent="success" icon={CircleCheck}>
              None firing
            </Badge>
          ) : (
            lookBadge(SEVERITY[worst.severity])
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
