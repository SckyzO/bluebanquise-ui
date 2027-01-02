import { useRef, type ReactNode } from 'react';
import { Needs } from '../../app/Needs';
import type { InventoryFact } from '../../data/inventoryFacts';
import type { ReadState, SlurmJob } from '../../data/model';
import type { HostInput } from '../../data/production';
import { selectNow, useSnapshot } from '../../data/source';
import type { GpuPresence } from './gpus';
import { GpusCard } from './GpusCard';
import { IdentityCard } from './IdentityCard';
import type { OpenLogbook } from './HostActionDialogs';
import { JobsCard } from './JobsCard';
import { JournalCard } from './JournalCard';
import { LatestLogs } from './LatestLogs';
import { MetricsCard } from './MetricsCard';
import { ProbesSummary } from './ProbesSummary';
import type { HostSection } from './sections';
import { useSize } from './useSize';

/** The steps of the Overview's width that its cards ask about, as its container queries have them. */
function widthOf({ width }: { width: number }): 'phone' | 'medium' | 'wide' {
  const rem = width / parseFloat(getComputedStyle(document.documentElement).fontSize);
  return rem < 48 ? 'phone' : rem < 117.5 ? 'medium' : 'wide';
}

/** A cell that takes the height its column has left, `least` at least, and gives it to its card. */
const TakesTheRest = ({ least, children }: { least: string; children: ReactNode }) => (
  // The card is out of the flow: what it holds scrolls, or follows its height, and never makes it.
  <div className={`relative flex-1 ${least}`}>
    <div className="absolute inset-0">{children}</div>
  </div>
);

const COLUMN = 'flex min-w-0 flex-col gap-6';

/**
 * The Overview, under the page's header, tiles and links row, laid out by its own width (a
 * container named `overview`; rem is 16 px). Three columns from 87.5rem: what there is to do (`todo`,
 * the to-do card the page gives while the host is out of production, then Probes, Jobs, Identity),
 * the measures (Metrics, GPUs), and what happened (Journal, Logs). They go down to the end of the
 * screen (`data-fills-page`, app/Shell.tsx) and end together: Identity, Metrics and Logs take the
 * height left. In two columns, from 48rem, Journal and Logs are a row under the two others; under
 * that, one column. The DOM order is the reading order at every width. A section in `absent` has no
 * card. Without Logs, the Journal has its place too.
 */
export function OverviewTab({
  input,
  known,
  jobs,
  jobsRead,
  paused,
  gpus,
  absent,
  onLogbook,
  todo,
}: {
  input: HostInput;
  /** The inventory facts some host has, for the Identity card. */
  known: ReadonlySet<InventoryFact>;
  /** The running jobs on the host, newest start first, as the page holds them for the Jobs section. */
  jobs: SlurmJob[];
  /** The read that gives `jobs`. */
  jobsRead: ReadState;
  paused: boolean;
  /** The host's GPUs, as the page found them: null for a host with none, and no card. */
  gpus: GpuPresence | null;
  /** The sections that this site or this host does not have. */
  absent: ReadonlySet<HostSection>;
  /** Opens the logbook dialog for the Journal's add field. */
  onLogbook: OpenLogbook;
  /** The to-do card, for a column with no room beside its title or with some. */
  todo?: (isNarrow: boolean) => ReactNode;
}) {
  const { detail } = input;
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  const { supervision } = detail;
  const read = detail.reads.supervision;
  const root = useRef<HTMLDivElement>(null);
  const width = useSize(root, widthOf) ?? 'phone';
  const isOut = todo !== undefined;
  // Where the left column has no room for it: on a phone, and under the steps of a host that is out.
  const foldsIdentity = width === 'phone' || (isOut && width !== 'wide');
  const hasLogs = !absent.has('logs');
  return (
    <div ref={root} className="@container/overview flex grow flex-col">
      <div className="grid grid-cols-1 gap-6 @min-[48rem]/overview:grid-cols-2 @min-[87.5rem]/overview:grow @min-[87.5rem]/overview:grid-cols-3">
        <div className={COLUMN}>
          {todo?.(width !== 'wide')}
          {!absent.has('probes') && (
            <ProbesSummary
              host={detail.host}
              supervision={supervision}
              read={read}
              now={now}
              oneLineEach={!isOut}
            />
          )}
          {!absent.has('jobs') && (
            <Needs part="slurmrestd" title="Jobs">
              <JobsCard
                input={input}
                jobs={jobs}
                read={jobsRead}
                now={now}
                isNarrow={width === 'medium'}
              />
            </Needs>
          )}
          <div className={foldsIdentity ? undefined : 'flex-1'}>
            <IdentityCard
              host={detail.host}
              inventory={detail.inventory}
              known={known}
              supervision={supervision}
              read={absent.has('probes') ? null : read}
              partitions={detail.host.partitions}
              isFolded={foldsIdentity}
            />
          </div>
        </div>
        <div className={COLUMN}>
          <TakesTheRest least="min-h-[38.75rem] @min-[48rem]/overview:min-h-[35rem]">
            <MetricsCard host={name} paused={paused} />
          </TakesTheRest>
          {gpus !== null && (
            <GpusCard
              host={name}
              inventory={detail.inventory}
              config={supervision?.config ?? null}
              paused={paused}
            />
          )}
        </div>
        <div
          className={`${COLUMN} @min-[48rem]/overview:col-span-2 @min-[48rem]/overview:grid @min-[87.5rem]/overview:col-span-1 @min-[87.5rem]/overview:flex ${
            hasLogs ? '@min-[48rem]/overview:grid-cols-2' : ''
          }`}
        >
          <div className={hasLogs ? undefined : 'flex-1'}>
            <JournalCard input={input} onLogbook={onLogbook} />
          </div>
          {hasLogs && (
            <TakesTheRest least="min-h-[16.25rem] @min-[56rem]/overview:min-h-[13.75rem] @min-[117.5rem]/overview:min-h-[15rem]">
              <LatestLogs host={name} />
            </TakesTheRest>
          )}
        </div>
      </div>
    </div>
  );
}
