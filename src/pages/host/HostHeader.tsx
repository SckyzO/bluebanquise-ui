import { Badge, Breadcrumb, PageHeader } from '@sckyzo/cosmos-react';
import { CircleX, Cpu, Network, Server } from 'lucide-react';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import { StateBadge } from '../../components/StateBadge';
import type { HostDetail } from '../../data/model';

export function HostHeader({
  detail,
  paused,
  onPaused,
}: {
  detail: HostDetail;
  paused: boolean;
  onPaused: (paused: boolean) => void;
}) {
  const { host, inventory: h } = detail;
  return (
    <PageHeader
      as="h1"
      title={host.name}
      icon={Server}
      breadcrumb={
        <Breadcrumb
          items={[{ label: 'Overview', href: '/' }, { label: h.group }, { label: host.name }]}
        />
      }
      meta={
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <PageHeader.MetaItem icon={Cpu}>
            {h.group} · {h.hw} · {h.os}
          </PageHeader.MetaItem>
          <PageHeader.MetaItem icon={Network}>
            {h.ip} · rack {h.rack}
          </PageHeader.MetaItem>
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <TimeRangeControls paused={paused} onPaused={onPaused} />
          <div
            role="group"
            aria-label="Federated state"
            className="flex flex-wrap items-center gap-2"
          >
            <span className="text-sm text-(--color-text-secondary)">Federated state</span>
            <StateBadge state={host.fed} />
            {host.hiddenError && (
              <Badge intent="danger" icon={CircleX}>
                Error under maintenance
              </Badge>
            )}
          </div>
        </div>
      }
    />
  );
}
