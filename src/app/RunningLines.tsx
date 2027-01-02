import { NotificationsPanel } from '@sckyzo/cosmos-react';
import { LoaderCircle } from 'lucide-react';
import { PACK_NAMES } from '../data/actionNames';
import { countText } from '../data/clusterSize';
import { namesText } from '../data/nodeset';
import type { RunningAction } from '../data/runningActions';
import { useRole } from './role';
import { formatClock, useTimeZone, zoneSuffix } from './time';

const Turning = ({ className }: { className?: string }) => (
  <LoaderCircle className={`${className} animate-spin motion-reduce:animate-none`} />
);

/** "by mlefevre · 24 nodes: c[041-064]"; in batches, how many nodes were sent. */
function sentText({ by, hosts, total }: RunningAction, user: string): string {
  const who = `by ${by === user ? 'you' : by}`;
  if (total !== null) return `${who} · ${countText(hosts.length)} nodes sent so far`;
  return `${who} · ${hosts.length === 1 ? hosts[0] : `${countText(hosts.length)} nodes: ${namesText(hosts)}`}`;
}

/** The actions that run, over the notifications of the bell: neither counted nor read. */
export function RunningLines({
  actions,
  onOpen,
}: {
  actions: readonly RunningAction[];
  onOpen(action: RunningAction): void;
}) {
  const { user } = useRole();
  const timeZone = useTimeZone();
  return actions.map((action) => (
    <NotificationsPanel.Item
      key={action.id}
      intent="info"
      icon={Turning}
      badgeLabel="Running"
      title={`${PACK_NAMES[action.pack]}: ${action.name}`}
      subtitle={sentText(action, user)}
      time={`since ${formatClock(action.since, timeZone)}${zoneSuffix(timeZone)}`}
      onClick={() => onOpen(action)}
    />
  ));
}
