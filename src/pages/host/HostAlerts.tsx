import { ActivityFeed, RelativeTime } from '@sckyzo/cosmos-react';
import { CircleX, Info, TriangleAlert, VolumeX, type LucideIcon } from 'lucide-react';
import { useConfig } from '../../config';
import type { Alert } from '../../data/model';
import { ExternalLinkButton } from './ExternalLinkButton';
import { alertmanagerUrl } from './links';
import { Panel } from '../../components/Panel';

const SEVERITY: Record<
  Alert['severity'],
  { icon: LucideIcon; intent: 'danger' | 'warning' | 'info' }
> = {
  critical: { icon: CircleX, intent: 'danger' },
  warning: { icon: TriangleAlert, intent: 'warning' },
  info: { icon: Info, intent: 'info' },
};

export function HostAlerts({ host, alerts, now }: { host: string; alerts: Alert[]; now: number }) {
  const { links } = useConfig();
  return (
    <Panel
      title="Alerts"
      action={<ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links, host)} />}
    >
      {alerts.length === 0 ? (
        <p className="text-sm text-(--color-text-secondary)">No alert on {host}.</p>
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
                    {a.state !== 'firing' && ` · ${a.state}`}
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
