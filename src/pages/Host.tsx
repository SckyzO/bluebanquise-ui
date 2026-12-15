import { EmptyState, Link } from '@sckyzo/cosmos-react';
import { CircleHelp } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import type { HostDetail, Snapshot } from '../data/model';
import { useHostDetail, useSnapshot } from '../data/source';
import { Drift } from './host/Drift';
import { HostActions } from './host/HostActions';
import { HostAlerts } from './host/HostAlerts';
import { HostEvents } from './host/HostEvents';
import { HostHeader } from './host/HostHeader';
import { HostJobs } from './host/HostJobs';
import { HostStates } from './host/HostStates';
import { HostTabs } from './host/HostTabs';
import { Inventory } from './host/Inventory';
import { Metrics } from './host/Metrics';
import { NotesCard } from './host/NotesCard';
import { Probes } from './host/Probes';

const selectNow = (s: Snapshot) => s.now;
const selectSources = (s: Snapshot) => s.sources;

function HostPage({ detail }: { detail: HostDetail }) {
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  // The pause belongs to this page: the range is the only thing that carries to another.
  const [paused, setPaused] = useState(false);
  const sources = useSnapshot(selectSources);
  const alerts = useSnapshot(
    useCallback((s: Snapshot) => s.alerts.filter((a) => a.host === name), [name])
  );
  const events = useSnapshot(
    useCallback((s: Snapshot) => s.events.filter((e) => e.host === name), [name])
  );
  const logs = useSnapshot(
    useCallback((s: Snapshot) => s.logs.filter((l) => l.host === name), [name])
  );
  const jobs = useSnapshot(
    useCallback((s: Snapshot) => s.actions.filter((j) => j.hosts.includes(name)), [name])
  );
  return (
    <div className="space-y-4">
      <HostHeader detail={detail} paused={paused} onPaused={setPaused} />
      <HostActions detail={detail} />
      <HostStates
        detail={detail}
        alerts={alerts.filter((a) => a.state === 'firing')}
        sources={sources}
        now={now}
      />
      {/* Rows of two. From xl the wide panel sets the height of its row and the narrow list
          (Alerts, Events) fills what is left, scrolling inside. Inventory keeps its height under
          Alerts, so a short Probes lets the row grow to Alerts' minimum plus Inventory. Actions
          and Drift take the taller one. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Probes supervision={detail.supervision} group={detail.inventory.group} now={now} />
        </div>
        <div className="flex flex-col gap-4">
          <div className="relative min-h-0 xl:min-h-36 xl:flex-1">
            <div className="flex flex-col xl:absolute xl:inset-0">
              <HostAlerts host={name} alerts={alerts} now={now} />
            </div>
          </div>
          <div className="shrink-0">
            <Inventory inventory={detail.inventory} />
          </div>
        </div>
        <div className="xl:col-span-2">
          <Metrics host={name} paused={paused} />
        </div>
        <div className="relative">
          <div className="flex flex-col xl:absolute xl:inset-0">
            <HostEvents events={events} now={now} />
          </div>
        </div>
        <div className="xl:col-span-2">
          <HostJobs jobs={jobs} now={now} />
        </div>
        <Drift supervision={detail.supervision} />
        <div className="xl:col-span-3">
          <HostTabs host={name} logs={logs} console={detail.console} />
        </div>
      </div>
      <NotesCard host={name} notes={detail.store.notes} now={now} />
    </div>
  );
}

export function Host() {
  const { name = '' } = useParams();
  const detail = useHostDetail(name);
  if (detail === null) {
    return (
      <EmptyState
        icon={CircleHelp}
        title={`No host named ${name}`}
        description="It is not in the inventory."
        action={<Link href="/">Back to the overview</Link>}
      />
    );
  }
  // A key per host: the pause of one host does not carry to the next.
  return <HostPage key={name} detail={detail} />;
}
