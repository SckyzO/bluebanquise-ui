import { EmptyState } from '@sckyzo/cosmos-react';
import { ClipboardCheck, Hourglass } from 'lucide-react';
import { useRole } from '../../app/role';
import type { Host, ReadState } from '../../data/model';
import { noHostDataText } from '../../data/production';

/** In the place of what Supervision says of the host, while `read` has given nothing of it: why. */
export function NoHostData({ host, read }: { host: Host; read: ReadState }) {
  return <EmptyState compact icon={Hourglass} title={noHostDataText(host, read)} />;
}

/** In the place of the probes of a host that Supervision says it never probed. */
export function NeverProbed() {
  const { canAct } = useRole();
  return (
    <EmptyState
      compact
      icon={ClipboardCheck}
      title="Never probed"
      description={`The loop has not reached this host yet.${canAct ? ' Probe now runs its checks.' : ''}`}
    />
  );
}
