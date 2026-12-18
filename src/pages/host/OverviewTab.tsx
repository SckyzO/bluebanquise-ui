import type { ReactNode } from 'react';
import type { LogLine, SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { IdentityCard } from './IdentityCard';
import { JobsCard } from './JobsCard';
import { LatestLogs } from './LatestLogs';
import { MetricTiles } from './MetricTiles';
import { NotesCard } from './NotesCard';
import { OpenIn } from './OpenIn';
import type { HostInput } from './production';
import { ProbesSummary } from './ProbesSummary';
import { ShortTimeline } from './ShortTimeline';
import { SystemTiles } from './SystemTiles';
import type { HostTab } from './tabs';

const selectNow = (s: Snapshot) => s.now;

/**
 * The Overview tab: from `xl` two columns, the left one two thirds wide and the right one never
 * under 18rem; below, one column in DOM order, the left column's cards then the right one's.
 * `backToProduction` heads the left column: the page gives the card while the host is out. The
 * four system tiles sit in a row above both columns.
 */
export function OverviewTab({
  input,
  logs,
  jobs,
  paused,
  onTab,
  backToProduction,
}: {
  input: HostInput;
  /** The host's lines, as the page holds them for the Logs tab. */
  logs: LogLine[];
  /** The running jobs on the host, newest start first, as the page holds them for the Jobs tab. */
  jobs: SlurmJob[];
  paused: boolean;
  onTab: (tab: HostTab) => void;
  backToProduction?: ReactNode;
}) {
  const { detail, events } = input;
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  return (
    <div className="flex flex-col gap-4">
      <SystemTiles input={input} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {backToProduction}
          <ProbesSummary supervision={detail.supervision} now={now} onTab={onTab} />
          <MetricTiles host={name} paused={paused} onTab={onTab} />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <JobsCard input={input} jobs={jobs} now={now} onTab={onTab} />
            <LatestLogs host={name} logs={logs} onTab={onTab} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <IdentityCard
            inventory={detail.inventory}
            supervision={detail.supervision}
            onTab={onTab}
          />
          <OpenIn host={name} />
          <NotesCard host={name} notes={detail.store.notes} now={now} />
          <ShortTimeline events={events} now={now} onTab={onTab} />
        </div>
      </div>
    </div>
  );
}
