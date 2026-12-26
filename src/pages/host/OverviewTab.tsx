import type { ReactNode } from 'react';
import { Needs } from '../../app/notConnected';
import type { InventoryFact } from '../../data/inventoryFacts';
import type { LogLine, SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import type { GpuPresence } from './gpus';
import { GpusCard } from './GpusCard';
import { IdentityCard } from './IdentityCard';
import type { OpenLogbook } from './HostActionDialogs';
import { JobsCard } from './JobsCard';
import { JournalCard } from './JournalCard';
import { LatestLogs } from './LatestLogs';
import { MetricTiles } from './MetricTiles';
import type { HostInput } from './production';
import { ProbesSummary } from './ProbesSummary';
import type { HostSection } from './sections';

const selectNow = (s: Snapshot) => s.now;

/**
 * Where each card of the block goes from 117.5rem, with the GPUs card. The grid would fill in DOM
 * order; the mockup puts GPUs under Metrics in the second column, then Logs, with Jobs beside them
 * at its own height: its cell does not stretch, so its card does not fill the two rows.
 */
const PLACES = {
  probes: '@min-[117.5rem]/overview:col-start-1 @min-[117.5rem]/overview:row-start-1',
  metrics: '@min-[117.5rem]/overview:col-start-2 @min-[117.5rem]/overview:row-start-1',
  gpus: '@min-[117.5rem]/overview:col-start-2 @min-[117.5rem]/overview:row-start-2',
  jobs: '@min-[117.5rem]/overview:col-start-1 @min-[117.5rem]/overview:row-start-2 @min-[117.5rem]/overview:row-span-2 @min-[117.5rem]/overview:self-start',
  logs: '@min-[117.5rem]/overview:col-start-2 @min-[117.5rem]/overview:row-start-3',
};

/**
 * The Overview, under the page's header, tiles and links row, laid out by its own width (a
 * container named `overview`; rem is 16 px). First `todo`, the to-do card the page gives while the
 * host is out of production, at full width. Then the cards, in one column, in two from 48rem (the
 * left two thirds wide, the right never under 18rem), in three equal ones from 117.5rem, where
 * Probes, Metrics, Jobs and Logs form a 2 x 2 block over the first two. A host with GPUs has a
 * GPUs card after Metrics, under it from 117.5rem. The DOM order is the reading order at every
 * width. A section in `absent` has no card: the others then fill the block in that order, the last
 * of an odd number over its two columns.
 */
export function OverviewTab({
  input,
  known,
  logs,
  jobs,
  paused,
  gpus,
  absent,
  onLogbook,
  todo,
}: {
  input: HostInput;
  /** The inventory facts some host has, for the Identity card. */
  known: ReadonlySet<InventoryFact>;
  /** The host's lines, as the page holds them for the Logs section. */
  logs: LogLine[];
  /** The running jobs on the host, newest start first, as the page holds them for the Jobs section. */
  jobs: SlurmJob[];
  paused: boolean;
  /** The host's GPUs, as the page found them: null for a host with none, and no card. */
  gpus: GpuPresence | null;
  /** The sections that this site or this host does not have. */
  absent: ReadonlySet<HostSection>;
  /** Opens the logbook dialog for the Journal's add field. */
  onLogbook: OpenLogbook;
  todo?: ReactNode;
}) {
  const { detail } = input;
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  const { supervision } = detail;
  const read = detail.reads.supervision;
  const probes = !absent.has('probes') && (
    <ProbesSummary host={detail.host} supervision={supervision} read={read} now={now} />
  );
  const metrics = <MetricTiles host={name} paused={paused} />;
  const gpusCard = gpus !== null && (
    <GpusCard
      host={name}
      inventory={detail.inventory}
      config={supervision?.config ?? null}
      paused={paused}
    />
  );
  const jobsCard = !absent.has('jobs') && (
    <Needs part="slurmrestd" title="Jobs">
      <JobsCard input={input} jobs={jobs} now={now} />
    </Needs>
  );
  const latest = !absent.has('logs') && (
    <Needs part="loki" title="Logs">
      <LatestLogs host={name} logs={logs} now={now} />
    </Needs>
  );
  const left = [probes, metrics, gpusCard, jobsCard, latest].filter((card) => card !== false);
  return (
    <div className="@container/overview flex flex-col gap-4">
      {todo}
      <div className="grid grid-cols-1 gap-4 @min-[48rem]/overview:grid-cols-[minmax(0,1.72fr)_minmax(18rem,1fr)] @min-[117.5rem]/overview:grid-cols-3">
        <div
          className={`flex min-w-0 flex-col gap-4 @min-[117.5rem]/overview:col-span-2 @min-[117.5rem]/overview:grid @min-[117.5rem]/overview:grid-cols-2 ${
            left.length === 1 || left.length === 3
              ? '@min-[117.5rem]/overview:[&>:last-child]:col-span-2'
              : ''
          }`}
        >
          {left.length === 5 ? (
            // The page decides: the grid keeps no place for a card that would hide.
            <>
              <div className={PLACES.probes}>{probes}</div>
              <div className={PLACES.metrics}>{metrics}</div>
              <div className={PLACES.gpus}>{gpusCard}</div>
              <div className={PLACES.jobs}>{jobsCard}</div>
              <div className={PLACES.logs}>{latest}</div>
            </>
          ) : (
            <>
              {probes}
              {metrics}
              {gpusCard}
              {jobsCard}
              {latest}
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <JournalCard input={input} onLogbook={onLogbook} />
          <IdentityCard
            host={detail.host}
            inventory={detail.inventory}
            known={known}
            supervision={supervision}
            read={absent.has('probes') ? null : read}
            partitions={detail.host.partitions}
          />
        </div>
      </div>
    </div>
  );
}
