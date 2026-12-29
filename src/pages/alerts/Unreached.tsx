import { AlertBanner } from '@sckyzo/cosmos-react';
import { breakable } from '../../components/breakable';
import type { Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { joinNames } from '../../data/joinNames';

/** Above that many, the hosts of a name are written as a node set. */
const NAMED_HOSTS = 3;

/** "NodeHighLoad on login2, NodeDown on c114 and c201, TargetDown (2)": each name once. */
function namesOf(unreached: Snapshot['unreached']): string {
  const byName = new Map<string, Snapshot['unreached']>();
  for (const a of unreached) byName.set(a.name, [...(byName.get(a.name) ?? []), a]);
  return [...byName]
    .flatMap(([name, alerts]) => {
      const hosts = alerts.flatMap((a) => a.host ?? []);
      const hostless = alerts.length - hosts.length;
      return [
        hostless > 0 && (hostless === 1 ? name : `${name} (${hostless})`),
        hosts.length > 0 &&
          `${name} on ${hosts.length > NAMED_HOSTS ? fold(hosts) : joinNames(hosts)}`,
      ].filter((part) => part !== false);
    })
    .join(', ');
}

/** The alerts that Prometheus fires and Alertmanager does not have: nobody was told of them. */
export function Unreached({ unreached }: { unreached: Snapshot['unreached'] }) {
  if (unreached.length === 0) return null;
  return (
    <AlertBanner intent="warning">
      {unreached.length === 1
        ? '1 alert fires in Prometheus and has not reached Alertmanager: '
        : `${unreached.length} alerts fire in Prometheus and have not reached Alertmanager: `}
      <span className="font-normal wrap-anywhere">{breakable(namesOf(unreached))}</span>
    </AlertBanner>
  );
}
