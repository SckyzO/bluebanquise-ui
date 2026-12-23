import { ActivityFeed, Card, EmptyState, Link, RelativeTime } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { BellOff, CircleX, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Alert, Snapshot } from '../../data/model';
import { NoDataYet } from '../../components/NoDataYet';
import { RefreshError } from '../../components/RefreshError';
import { ScrollRegion } from '../../components/ScrollRegion';
import { readRefreshError } from '../../data/refreshError';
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
const selectRead = (s: Snapshot) => s.reads.alerts;

// Operator: the first FIRST_ROWS, the rest is a click away. Viewer (`fill`): every one, in the
// column's height, scrolled inside the card.
const FIRST_ROWS = 4;

export function FiringAlerts({ fill = false }: { fill?: boolean }) {
  const alerts = useSnapshot(selectAlerts);
  const now = useSnapshot(selectNow);
  const read = useSnapshot(selectRead);
  const firing = firingAlerts(alerts);
  return (
    <Card padding="none" className={fill ? 'flex min-h-0 flex-1 flex-col' : undefined}>
      <Card.Header>
        <div className="flex w-full items-center justify-between gap-4">
          <h2 className="text-base font-semibold">Firing alerts</h2>
          <Link href="/alerts">
            {read.asOf === null ? 'View all' : `View all ${firing.length}`}
          </Link>
        </div>
      </Card.Header>
      <Card.Body className={fill ? 'flex min-h-0 flex-1 flex-col' : undefined}>
        <RefreshError error={readRefreshError(read, 'Alertmanager')} className="mb-2" />
        {read.asOf === null ? (
          <NoDataYet waiting={{ read, source: 'Alertmanager' }} />
        ) : firing.length === 0 ? (
          <EmptyState
            compact
            icon={BellOff}
            title="No alert is firing"
            description="Alertmanager has no firing alert for this cluster."
          />
        ) : (
          <MaybeScroll fill={fill}>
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
                      <Link
                        href={`/alerts?alert=${a.fp}`}
                        aria-label={a.host === null ? undefined : `${a.name} on ${a.host}`}
                        className="font-medium"
                      >
                        {a.name}
                      </Link>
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
          </MaybeScroll>
        )}
      </Card.Body>
    </Card>
  );
}

// Without `fill` the list flows with the page.
function MaybeScroll({ fill, children }: { fill: boolean; children: ReactNode }) {
  return fill ? (
    <ScrollRegion label="Firing alerts, scrollable">{children}</ScrollRegion>
  ) : (
    children
  );
}
