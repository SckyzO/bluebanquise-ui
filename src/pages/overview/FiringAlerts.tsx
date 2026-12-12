import { ActivityFeed, Card, Link, RelativeTime } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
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

// Operator: the first FIRST_ROWS, the rest is a click away. Viewer (`fill`): every one, in the
// column's height, scrolled inside the card.
const FIRST_ROWS = 4;

export function FiringAlerts({ fill = false }: { fill?: boolean }) {
  const alerts = useSnapshot(selectAlerts);
  const now = useSnapshot(selectNow);
  const firing = firingAlerts(alerts);
  return (
    <Card padding="none" className={fill ? 'flex min-h-0 flex-1 flex-col' : undefined}>
      <Card.Header>
        <div className="flex w-full items-center justify-between gap-4">
          <h2 className="text-base font-semibold">Firing alerts</h2>
          <Link href="/alerts">View all {firing.length}</Link>
        </div>
      </Card.Header>
      <Card.Body className={fill ? 'flex min-h-0 flex-1 flex-col' : undefined}>
        {firing.length === 0 ? (
          <p className="text-sm text-(--color-text-secondary)">No alert is firing.</p>
        ) : (
          <Scroller fill={fill}>
            <ActivityFeed aria-label="Firing alerts">
              {firing.slice(0, fill ? firing.length : FIRST_ROWS).map((a) => {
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
          </Scroller>
        )}
      </Card.Body>
    </Card>
  );
}

// In a filled card the list scrolls inside it. The region is focusable and named so the keyboard
// scrolls it; without `fill` it is not there and the list flows with the page.
function Scroller({ fill, children }: { fill: boolean; children: ReactNode }) {
  if (!fill) return children;
  return (
    <div
      role="region"
      aria-label="Firing alerts, scrollable"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      {children}
    </div>
  );
}
