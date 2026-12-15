import { ActivityFeed, EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { BellOff, VolumeX } from 'lucide-react';
import { useConfig } from '../../config';
import type { Alert } from '../../data/model';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { alertmanagerUrl } from '../../app/links';
import { Panel } from '../../components/Panel';
import { SEVERITY } from '../../components/severity';

export function HostAlerts({ host, alerts, now }: { host: string; alerts: Alert[]; now: number }) {
  const { links } = useConfig();
  return (
    <Panel
      title="Alerts"
      fill
      scroll
      action={<ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links, host)} />}
    >
      {alerts.length === 0 ? (
        <EmptyState
          compact
          icon={BellOff}
          title={`No alert on ${host}`}
          description="Alertmanager has nothing firing, pending or silenced on this host."
        />
      ) : (
        <ActivityFeed aria-label={`Alerts on ${host}`}>
          {alerts.map((a) => {
            const silenced = a.state === 'silenced';
            const { icon, intent } = SEVERITY[a.severity];
            return (
              <ActivityFeed.Item
                key={a.fp}
                icon={silenced ? VolumeX : icon}
                intent={silenced ? 'neutral' : intent}
                timestamp={<RelativeTime value={a.since} now={now} />}
              >
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="font-medium">{a.name}</span>
                  <span className="text-xs text-(--color-text-secondary)">
                    {a.severity}
                    {a.state !== 'firing' && `, ${a.state}`}
                  </span>
                </span>
                <span className="line-clamp-2 text-xs break-words text-(--color-text-secondary)">
                  {a.summary}
                </span>
              </ActivityFeed.Item>
            );
          })}
        </ActivityFeed>
      )}
    </Panel>
  );
}
