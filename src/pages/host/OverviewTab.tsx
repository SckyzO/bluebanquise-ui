import { useCallback, useMemo } from 'react';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { IdentityCard } from './IdentityCard';
import { JobsCard } from './JobsCard';
import { createJobsOn } from './jobsOn';
import { LatestLogs } from './LatestLogs';
import { MetricTiles } from './MetricTiles';
import { NotesCard } from './NotesCard';
import { OpenIn } from './OpenIn';
import type { HostInput } from './production';
import { ProbesSummary } from './ProbesSummary';
import { ShortTimeline } from './ShortTimeline';
import { StateCard } from './StateCard';
import type { HostTab } from './tabs';

const selectNow = (s: Snapshot) => s.now;

/**
 * The Overview tab: from `xl` two columns, the left one two thirds wide and the right one never
 * under 18rem; below, one column in DOM order, the left column's cards then the right one's.
 */
export function OverviewTab({
  input,
  paused,
  onTab,
}: {
  input: HostInput;
  paused: boolean;
  onTab: (tab: HostTab) => void;
}) {
  const { detail, events } = input;
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  const logs = useSnapshot(
    useCallback((s: Snapshot) => s.logs.filter((l) => l.host === name), [name])
  );
  const jobsOn = useMemo(() => createJobsOn(), []);
  const jobs = useSnapshot(
    useCallback((s: Snapshot) => jobsOn(s.jobs.running, name), [jobsOn, name])
  );
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <ProbesSummary supervision={detail.supervision} now={now} onTab={onTab} />
        <MetricTiles host={name} paused={paused} onTab={onTab} />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <JobsCard host={name} jobs={jobs} slurm={detail.host.slurm} now={now} onTab={onTab} />
          <LatestLogs host={name} logs={logs} onTab={onTab} />
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <StateCard input={input} />
        <IdentityCard inventory={detail.inventory} supervision={detail.supervision} onTab={onTab} />
        <OpenIn host={name} />
        <NotesCard host={name} notes={detail.store.notes} now={now} />
        <ShortTimeline events={events} now={now} onTab={onTab} />
      </div>
    </div>
  );
}
