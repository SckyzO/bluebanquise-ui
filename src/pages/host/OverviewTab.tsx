import type { ReactNode } from 'react';
import type { LogLine, SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { IdentityCard } from './IdentityCard';
import type { OpenLogbook } from './HostActionDialogs';
import { JobsCard } from './JobsCard';
import { JournalCard } from './JournalCard';
import { LatestLogs } from './LatestLogs';
import { MetricTiles } from './MetricTiles';
import { OpenIn } from './OpenIn';
import type { HostInput } from './production';
import { ProbesSummary } from './ProbesSummary';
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
  onLogbook,
  backToProduction,
}: {
  input: HostInput;
  /** The host's lines, as the page holds them for the Logs tab. */
  logs: LogLine[];
  /** The running jobs on the host, newest start first, as the page holds them for the Jobs tab. */
  jobs: SlurmJob[];
  paused: boolean;
  onTab: (tab: HostTab) => void;
  /** Opens the logbook dialog for the Journal's add field. */
  onLogbook: OpenLogbook;
  backToProduction?: ReactNode;
}) {
  const { detail } = input;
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
          <JournalCard input={input} onTab={onTab} onLogbook={onLogbook} />
          <IdentityCard
            inventory={detail.inventory}
            supervision={detail.supervision}
            onTab={onTab}
          />
          <OpenIn host={name} />
        </div>
      </div>
    </div>
  );
}
