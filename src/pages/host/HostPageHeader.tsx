import { Badge, Breadcrumb, Button, PageHeader, Spinner, Tooltip } from '@sckyzo/cosmos-react';
import { Cpu, Network, RefreshCw, Server } from 'lucide-react';
import { useCallback } from 'react';
import { useTimeZone, formatWhen } from '../../app/time';
import { PROBE_TOOLTIP, menuLabel, type DirectKey } from '../../components/actionAsks';
import { PowerMenu } from '../../components/PowerMenu';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import type { HostDetail, PowerAction, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { ActionsMenu } from './ActionsMenu';
import type { OpenDialog } from './HostActionDialogs';
import { productionOf, type Production } from './production';

const POWER_KEYS: Record<PowerAction, DirectKey | 'powerOff' | 'powerReset'> = {
  on: 'powerOn',
  off: 'powerOff',
  reset: 'powerReset',
  pxe: 'bootPxe',
  disk: 'bootDisk',
  bios: 'bootBios',
};

const selectNow = (s: Snapshot) => s.now;
const selectSources = (s: Snapshot) => s.sources;

const PACK_LABEL = { supervision: 'Supervision', slurm: 'Slurm' } as const;

function ProductionPill({ detail, production }: { detail: HostDetail; production: Production }) {
  const now = useSnapshot(selectNow);
  const sources = useSnapshot(selectSources);
  const timeZone = useTimeZone();
  if (production.state === 'in') return <Badge intent="success">In production</Badge>;
  if (production.state === 'out') {
    return (
      <Badge intent="warning">
        {production.toHandle > 0
          ? `Out of production: ${production.toHandle} to handle`
          : 'Out of production'}
      </Badge>
    );
  }
  const pack = PACK_LABEL[production.pack];
  const since =
    production.pack === 'supervision' ? detail.supervision.lastProbe : sources.slurm.asOf || null;
  return (
    <Tooltip
      content={
        since === null
          ? `No data from ${pack} yet`
          : `No fresh data from ${pack} since ${formatWhen(since, now, timeZone)}`
      }
    >
      <span tabIndex={0}>
        <Badge intent="neutral">State unknown</Badge>
      </span>
    </Tooltip>
  );
}

/**
 * The header of the host page: breadcrumb, name, production pill, meta, and at the end of the line
 * the time range, Probe now, Power and Actions. The dialogs are the page's (`HostActionDialogs`).
 */
export function HostPageHeader({
  detail,
  paused,
  onPaused,
  onOpen,
  onDirect,
}: {
  detail: HostDetail;
  paused: boolean;
  onPaused: (paused: boolean) => void;
  onOpen: OpenDialog;
  onDirect: (key: DirectKey) => void;
}) {
  const { host, inventory: h } = detail;
  const sources = useSnapshot(selectSources);
  // A Supervision probe job that runs on this host holds it.
  const probing = useSnapshot(
    useCallback(
      (s: Snapshot) =>
        s.actions.some(
          (j) =>
            j.pack === 'supervision' &&
            j.action === 'probe' &&
            j.state === 'running' &&
            j.hosts.includes(host.name)
        ),
      [host.name]
    )
  );
  // With stale Operation data nothing is disabled: the pack answers for itself.
  const operationFresh = host.packs.operation !== 'unknown' && sources.operation.asOf !== 0;
  const power = operationFresh && (host.power === 'on' || host.power === 'off') ? host.power : null;
  return (
    <PageHeader
      as="h1"
      title={host.name}
      icon={Server}
      breadcrumb={<Breadcrumb items={[{ label: 'Hosts', href: '/hosts' }, { label: host.name }]} />}
      meta={
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <ProductionPill detail={detail} production={productionOf(host)} />
          <PageHeader.MetaItem icon={Cpu}>
            {h.group}, {h.hw}, {h.os}
          </PageHeader.MetaItem>
          <PageHeader.MetaItem icon={Network}>
            {h.ip}, rack {h.rack}
          </PageHeader.MetaItem>
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <TimeRangeControls paused={paused} onPaused={onPaused} />
          <Tooltip content={PROBE_TOOLTIP}>
            <Button
              icon={probing ? Spinner : RefreshCw}
              disabled={probing}
              onClick={() => onDirect('probe')}
            >
              {probing ? 'Probing…' : menuLabel('probe')}
            </Button>
          </Tooltip>
          <PowerMenu
            power={power}
            tooltip="Operation runs bluebanquise-power through the BMC. Off and reset kill the running jobs."
            onPick={(action) => {
              const key = POWER_KEYS[action];
              if (key === 'powerOff' || key === 'powerReset') onOpen(key);
              else onDirect(key);
            }}
          />
          <ActionsMenu detail={detail} onOpen={onOpen} onDirect={onDirect} />
        </div>
      }
    />
  );
}
