import { ActivityFeed, Card, Link, RelativeTime } from '@sckyzo/cosmos-react';
import { CircleX, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Alert, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { firingAlerts } from './stats';

const LOOKS: Record<
  Alert['severity'],
  { icon: LucideIcon; intent: 'danger' | 'warning' | 'info' }
> = {
  critical: { icon: CircleX, intent: 'danger' },
  warning: { icon: TriangleAlert, intent: 'warning' },
  info: { icon: Info, intent: 'info' },
};

const selectAlerts = (s: Snapshot) => s.alerts;
const selectNow = (s: Snapshot) => s.now;

export function FiringAlerts() {
  const alerts = useSnapshot(selectAlerts);
  const now = useSnapshot(selectNow);
  const firing = firingAlerts(alerts);
  return (
    <Card padding="none">
      <Card.Header>
        <div className="flex w-full items-center justify-between gap-4">
          <h2 className="text-base font-semibold">Firing alerts</h2>
          <Link href="/alerts">View all {firing.length}</Link>
        </div>
      </Card.Header>
      <Card.Body>
        {firing.length === 0 ? (
          <p className="text-sm text-(--color-text-secondary)">No alert is firing.</p>
        ) : (
          <ActivityFeed aria-label="Firing alerts">
            {firing.slice(0, 6).map((a) => {
              const { icon, intent } = LOOKS[a.severity];
              return (
                <ActivityFeed.Item
                  key={a.fp}
                  icon={icon}
                  intent={intent}
                  timestamp={<RelativeTime value={a.since} now={now} />}
                >
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">{a.name}</span>
                    {a.host !== null && <span className="font-mono text-sm">{a.host}</span>}
                    <span className="text-xs text-(--color-text-secondary)">{a.severity}</span>
                  </span>
                  <span className="line-clamp-2 text-xs break-words text-(--color-text-secondary)">
                    {a.summary}
                  </span>
                </ActivityFeed.Item>
              );
            })}
          </ActivityFeed>
        )}
      </Card.Body>
    </Card>
  );
}
