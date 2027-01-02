import { NotificationsPanel } from '@sckyzo/cosmos-react';
import { PACK_NAMES } from '../data/actionNames';
import { countText } from '../data/clusterSize';
import { namesText } from '../data/nodeset';
import type { RunningAction } from '../data/runningActions';
import { useSnapshot } from '../data/source';
import { useRole } from './role';
import { formatWhen, useTimeZone } from './time';

/** The wheel of what runs, as that of a Cosmos button that loads. */
export const Wheel = ({ className }: { className?: string }) => (
  <span
    aria-hidden="true"
    className={`${className} block animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:rotate-45 motion-reduce:animate-none`}
  />
);

/** "by mlefevre · 24 nodes: c[041-064]"; in batches, how many nodes were sent. */
function sentText({ by, hosts, total }: RunningAction, user: string): string {
  const who = `by ${by === user ? 'you' : by}`;
  if (total !== null)
    return `${who} · ${countText(hosts.length)} of ${countText(total)} nodes sent`;
  return `${who} · ${hosts.length === 1 ? hosts[0] : `${countText(hosts.length)} nodes: ${namesText(hosts)}`}`;
}

function RunningLine({ action, onOpen }: { action: RunningAction; onOpen(): void }) {
  const { user } = useRole();
  const timeZone = useTimeZone();
  // The text, not the time: a line of 10,000 nodes is not written again at each tick.
  const since = useSnapshot((s) => formatWhen(action.since, s.now, timeZone));
  return (
    <NotificationsPanel.Item
      intent="info"
      // Cosmos cuts what is under the title: a phone has two lines for it.
      className="max-sm:[&_p:nth-of-type(2)]:line-clamp-2 max-sm:[&_p:nth-of-type(2)]:wrap-anywhere max-sm:[&_p:nth-of-type(2)]:whitespace-normal"
      icon={Wheel}
      badgeLabel="RUNNING"
      title={`${PACK_NAMES[action.pack]}: ${action.name}`}
      subtitle={sentText(action, user)}
      time={`since ${since}`}
      onClick={onOpen}
    />
  );
}

/** The actions that run, over the notifications of the bell: neither counted nor read. */
export function RunningLines({
  actions,
  onOpen,
}: {
  actions: readonly RunningAction[];
  onOpen(action: RunningAction): void;
}) {
  return actions.map((action) => (
    <RunningLine key={action.id} action={action} onOpen={() => onOpen(action)} />
  ));
}
