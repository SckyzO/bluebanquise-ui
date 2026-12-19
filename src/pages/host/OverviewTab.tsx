import type { ReactNode } from 'react';
import type { LogLine, SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { IdentityCard } from './IdentityCard';
import type { OpenLogbook } from './HostActionDialogs';
import { JobsCard } from './JobsCard';
import { JournalCard } from './JournalCard';
import { LatestLogs } from './LatestLogs';
import { MetricTiles } from './MetricTiles';
import type { HostInput } from './production';
import { ProbesSummary } from './ProbesSummary';

const selectNow = (s: Snapshot) => s.now;

/**
 * The Overview, under the page's header, tiles and links row, laid out by its own width (a
 * container named `overview`; rem is 16 px). First `todo`, the to-do card the page gives while the
 * host is out of production, at full width. Then the cards, in one column, in two from 48rem (the
 * left two thirds wide, the right never under 18rem), in three equal ones from 117.5rem, where
 * Probes, Metrics, Jobs and Logs form a 2 x 2 block over the first two. The DOM order is the
 * reading order at every width.
 */
export function OverviewTab({
  input,
  logs,
  jobs,
  paused,
  onLogbook,
  todo,
}: {
  input: HostInput;
  /** The host's lines, as the page holds them for the Logs section. */
  logs: LogLine[];
  /** The running jobs on the host, newest start first, as the page holds them for the Jobs section. */
  jobs: SlurmJob[];
  paused: boolean;
  /** Opens the logbook dialog for the Journal's add field. */
  onLogbook: OpenLogbook;
  todo?: ReactNode;
}) {
  const { detail } = input;
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  return (
    <div className="@container/overview flex flex-col gap-4">
      {todo}
      <div className="grid grid-cols-1 gap-4 @min-[48rem]/overview:grid-cols-[minmax(0,1.72fr)_minmax(18rem,1fr)] @min-[117.5rem]/overview:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 @min-[117.5rem]/overview:col-span-2 @min-[117.5rem]/overview:grid @min-[117.5rem]/overview:grid-cols-2">
          <ProbesSummary supervision={detail.supervision} now={now} />
          <MetricTiles host={name} paused={paused} />
          <JobsCard input={input} jobs={jobs} now={now} />
          <LatestLogs host={name} logs={logs} now={now} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <JournalCard input={input} onLogbook={onLogbook} />
          <IdentityCard
            inventory={detail.inventory}
            supervision={detail.supervision}
            partitions={detail.host.partitions}
          />
        </div>
      </div>
    </div>
  );
}
