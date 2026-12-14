import { User } from 'lucide-react';
import { Panel } from '../../components/Panel';

/** How Alertmanager routes: what the cluster's route tree says, in a few words. */
export function Routing() {
  return (
    <Panel title="Routing">
      <div className="flex flex-col gap-2 text-sm text-(--color-text-secondary)">
        <p>
          Grouped by <span className="font-mono">alertname, rack</span>; waits 30 s (group_wait)
        </p>
        <p className="flex items-center gap-2">
          <User aria-hidden className="size-4" />
          <span>
            Receiver <b className="text-(--color-text-primary)">hpc-oncall</b>, by email and chat
          </span>
        </p>
        <p>
          A firing NodeDown inhibits the BlueBanquiseHostError and NodeBMCUnreachable alerts of its
          host.
        </p>
      </div>
    </Panel>
  );
}
