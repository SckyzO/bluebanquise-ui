import { KpiCard, KpiGrid } from '@sckyzo/cosmos-react';
import { Activity, Bell, CircleCheck, Cpu, Gpu, Server, type LucideIcon } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { usePageAccess } from '../../app/pages';
import { freshness } from '../../components/freshness';
import { RefreshError } from '../../components/RefreshError';
import { listOf } from '../../components/table/pageOf';
import { useLongRow, useWindow } from '../../components/table/widths';
import { useConfig } from '../../config';
import { countText, isLarge } from '../../data/clusterSize';
import type { Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { noDataText, waitingForHosts, waitingForStore } from '../../data/noData';
import {
  hasNoPack,
  hasSlurm,
  isInstalled,
  SUMMARY_READS,
  waitingForStates,
} from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';
import { missingLine } from '../operations/missing';
import { nodesOf, oldestAge } from '../operations/stages';
import { notReadText, STALE } from '../slurm/selectors';
import { MetricKpi } from './MetricKpi';
import { useNowData } from './nowData';
import { computeOf, infrastructureOf, type RedRule } from './tileCounts';
import { useTile } from './useTile';

const selectHosts = (s: Snapshot) => s.hosts;
const selectReads = (s: Snapshot) => s.reads;
const selectNow = (s: Snapshot) => s.now;
const selectJobCounts = (s: Snapshot) => s.jobCounts;
const selectSize = (s: Snapshot) => s.inventory.length;
/** Every host is a node of Slurm: there is no infrastructure to count. */
const hasNodesAlone = (s: Snapshot): boolean =>
  waitingForInfrastructure(s) === null &&
  s.hosts.length > 0 &&
  s.hosts.every((h) => h.slurm !== null);

/** Why the page cannot say which hosts are nodes of Slurm yet; null once it can. */
function waitingForNodes({ reads, sources }: Snapshot): string | null {
  const hosts = waitingForHosts(reads);
  if (hosts !== null) return noDataText(hosts);
  if (reads.slurmSummary.asOf !== null) return null;
  return notReadText({ sources }) ?? noDataText({ read: reads.slurmSummary, source: 'Slurm' });
}

/**
 * The same of the nodes that are down. Slurm no longer hears some of those it drains: only Supervision
 * says that they are in maintenance and not down, so its first answer is awaited, or its failure.
 */
function waitingForDown(s: Snapshot): string | null {
  const nodes = waitingForNodes(s);
  if (nodes !== null) return nodes;
  const read = s.reads.supervisionSummary;
  const awaited = isInstalled(s.sources.supervision) && read.asOf === null && read.failure === null;
  return awaited && s.hosts.some((h) => h.notResponding)
    ? noDataText({ read, source: 'Supervision' })
    : null;
}

/** Why the page cannot say which hosts are OK yet; null once it can. */
function waitingForInfrastructure(s: Snapshot): string | null {
  const waiting = waitingForStates(s);
  // `Kpis` leaves the tile out of a site with no pack.
  if (waiting !== null && waiting !== 'noPack') return noDataText(waiting);
  return hasSlurm(s) ? waitingForNodes(s) : null;
}

/** What Slurm last said is old: why, null while it is not. */
function oldSlurm({ sources, now }: Snapshot): string | null {
  const old = freshness(sources.slurm, sources.slurm.judgedAt ?? now) === 'stale';
  return old ? (notReadText({ sources }) ?? STALE) : null;
}

/** Slurm does not say its jobs: the pack cannot read it, or its data is old. */
const oldJobs = (s: Snapshot): string | null => notReadText(s) ?? oldSlurm(s);

function useRedRule(): RedRule {
  const { overview, operations } = useConfig();
  return {
    percent: overview.downRedPercent,
    rack: overview.downRedRack,
    whole: operations.stormRackPercent,
  };
}

/** A tile with no number: amber is for a source that answered and went quiet. */
const missing = (waiting: string | null, old: string | null) =>
  waiting !== null
    ? { value: 'No data yet', sub: waiting }
    : old !== null
      ? { value: 'Stale', intent: 'warning' as const, sub: old }
      : null;

/**
 * The issues that nobody is on, as Now counts them: its Detected stage, where the tile leads. While a
 * source of the count has no fresh data, none is no zero, and any other number is without what the
 * source would add: the line says so.
 */
function IssuesKpi() {
  const { stages, waiting } = useNowData();
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const { counters, rows } = stages;
  const { count } = counters.detected;
  // Every issue is Detected or Taken: the Now tab's badge.
  const issues = count + counters.taken.count;
  const detected = rows.filter((r) => r.stage === 'detected');
  // Before the store has said who is on what, every issue is among them, and none is known to be
  // nobody's.
  const awaited = waitingForStore(reads) !== null;
  const source = waiting.detected ?? null;
  const isNone = source !== null && count === 0;
  const isOld = isNone && source.since !== null;
  const all = `${countText(issues)} ${issues === 1 ? 'issue' : 'issues'}`;
  const line =
    issues === 0
      ? 'no issue'
      : (awaited ? all : `of ${all}`) +
        (detected.length === 0 ? '' : `. ${nodesOf(detected)}${oldestAge(detected, now)}`);
  return (
    <KpiCard
      label="Issues, nobody on it"
      icon={useIcon(Bell)}
      href="/operations?stage=detected"
      value={isOld ? 'Stale' : isNone || awaited ? 'No data yet' : countText(count)}
      intent={isOld || (!isNone && !awaited && count > 0) ? 'warning' : 'neutral'}
      sub={
        <>
          {/* A long host name has no space to break at: it breaks anywhere rather than leave the card. */}
          {!isNone && <span className="block wrap-anywhere">{line}</span>}
          {source !== null && <span className="block">{missingLine(source)}</span>}
        </>
      }
    />
  );
}

function ComputeKpi() {
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const none = missing(useSnapshot(waitingForDown), useSnapshot(oldSlurm));
  const { percent, rack, whole } = useRedRule();
  const counts = useMemo(
    () => computeOf(hosts, { percent, rack, whole }),
    [hosts, percent, rack, whole]
  );
  const canOpen = usePageAccess()('/slurm') === 'open';
  return (
    <KpiCard
      label="Compute nodes in production"
      icon={useIcon(CircleCheck)}
      href={canOpen ? '/slurm' : '/hosts'}
      value={none?.value ?? `${countText(counts.production)} / ${countText(counts.total)}`}
      intent={none === null ? (counts.red ? 'danger' : 'neutral') : none.intent}
      sub={
        <>
          <span className="block wrap-anywhere">{none?.sub ?? counts.line}</span>
          {none === null && <RefreshError error={readRefreshError(reads.slurmSummary, 'Slurm')} />}
        </>
      }
    />
  );
}

/** The hosts that are no node of Slurm; every host of a site without Slurm. */
function InfrastructureKpi({ slurm }: { slurm: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const none = missing(useSnapshot(waitingForInfrastructure), null);
  const { percent, rack, whole } = useRedRule();
  const counts = useMemo(
    () => infrastructureOf(hosts, slurm, { percent, rack, whole }),
    [hosts, slurm, percent, rack, whole]
  );
  const { notOk } = counts;
  const href =
    none !== null || notOk.length === 0
      ? '/hosts'
      : (listOf(fold(notOk)) ?? '/hosts?state=error,maintenance,unknown');
  return (
    <KpiCard
      label={slurm ? 'Infrastructure nodes OK' : 'Hosts OK'}
      icon={useIcon(Server)}
      href={href}
      value={none?.value ?? `${countText(counts.ok)} / ${countText(counts.total)}`}
      intent={none === null && counts.red ? 'danger' : 'neutral'}
      sub={
        <>
          <span className="block wrap-anywhere">{none?.sub ?? counts.line}</span>
          {none === null &&
            SUMMARY_READS.map(({ key, source }) => (
              <RefreshError key={key} error={readRefreshError(reads[key], source)} />
            ))}
        </>
      }
    />
  );
}

/** From the text of Slurm's summary, which every role reads: the jobs themselves are an operator's. */
function JobsKpi() {
  const jobs = useSnapshot(selectJobCounts);
  const reads = useSnapshot(selectReads);
  const waiting = useSnapshot(waitingForNodes);
  const old = useSnapshot(oldJobs);
  const canOpen = usePageAccess()('/slurm') === 'open';
  // The pack that says why it cannot read Slurm did answer.
  const none = missing(old === null ? waiting : null, old);
  return (
    <KpiCard
      label="Jobs"
      icon={useIcon(Activity)}
      href={canOpen ? '/slurm' : undefined}
      value={none?.value ?? (jobs === null ? 'No data' : `${countText(jobs.running)} running`)}
      intent={none?.intent}
      sub={
        none?.sub ?? (
          <>
            {jobs === null ? 'Slurm does not count its jobs' : `${countText(jobs.pending)} pending`}
            <RefreshError error={readRefreshError(reads.slurmSummary, 'Slurm')} />
          </>
        )
      }
    />
  );
}

/**
 * Rows of `perRow` tiles, where the last row shares its width. `KpiGrid` counts by the width of a
 * card: it gives one a row on a phone, and more than three to a large cluster, whose numbers are
 * longer.
 */
function RowsOf({ perRow, tiles }: { perRow: 2 | 3; tiles: ReactElement[] }) {
  const last = tiles.length % perRow || perRow;
  const spanOf = (index: number) => SPANS[index < tiles.length - last ? perRow : last]!;
  return (
    <div
      className={
        perRow === 2
          ? // A narrow tile keeps its number on one line.
            'grid grid-cols-6 gap-2.5 [&_.text-3xl]:text-2xl! [&>*>*]:p-3.5!'
          : 'grid grid-cols-6 gap-4'
      }
    >
      {tiles.map((tile, index) => (
        <div key={tile.key} className={`grid min-w-0 grid-cols-1 ${spanOf(index)}`}>
          {tile}
        </div>
      ))}
    </div>
  );
}

/** All the tiles in one row. */
function OneRow({ tiles }: { tiles: ReactElement[] }) {
  return (
    <div
      className="grid gap-4"
      style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}
    >
      {tiles.map((tile) => (
        <div key={tile.key} className="grid min-w-0 grid-cols-1">
          {tile}
        </div>
      ))}
    </div>
  );
}

/** Of six columns, for one, two or three tiles in the row. */
const SPANS: Record<number, string> = { 1: 'col-span-6', 2: 'col-span-3', 3: 'col-span-2' };

/** The icon of a tile: a narrow one on a phone has none. */
const useIcon = (icon: LucideIcon) => (useWindow().phone ? undefined : icon);

function Tiles({ tiles }: { tiles: ReactElement[] }) {
  const large = isLarge(useSnapshot(selectSize));
  const { phone } = useWindow();
  const longRow = useLongRow();
  if (phone) return <RowsOf perRow={2} tiles={tiles} />;
  if (!large) return <KpiGrid>{tiles}</KpiGrid>;
  return longRow ? <OneRow tiles={tiles} /> : <RowsOf perRow={3} tiles={tiles} />;
}

/** The six numbers of a site with Slurm, five without a GPU or without a host that is no node. */
function SlurmKpis() {
  const noInfrastructure = useSnapshot(hasNodesAlone);
  const cpuIcon = useIcon(Cpu);
  const gpuIcon = useIcon(Gpu);
  const cpu = useTile('cpuAllocated', false, 100, false);
  // Hidden once neither the headline of the GPU tile nor the range of the page has a point: a
  // cluster with no GPU has no series. Shown while the first answers are pending and after a
  // failure, so that the row does not shift on load, and a range change does not touch it.
  const gpu = useTile('gpuAllocated', false, 100, false);
  // A list, not children that draw nothing: a grid keeps a cell for each.
  const tiles = [
    <IssuesKpi key="issues" />,
    <ComputeKpi key="compute" />,
    ...(noInfrastructure ? [] : [<InfrastructureKpi key="infrastructure" slurm />]),
    <JobsKpi key="jobs" />,
    <MetricKpi
      key="cpu"
      label="CPU allocated"
      icon={cpuIcon}
      kpi="cpuAllocated"
      tile={cpu}
      unit="%"
      sub="of the Slurm CPUs"
    />,
    ...(gpu.absent
      ? []
      : [
          <MetricKpi
            key="gpu"
            label="GPU allocated"
            icon={gpuIcon}
            kpi="gpuAllocated"
            tile={gpu}
            unit="%"
            sub="of the Slurm GPUs"
          />,
        ]),
  ];
  return <Tiles tiles={tiles} />;
}

/** The state of the cluster in six numbers, fewer on a site that lacks a source of one. */
export function Kpis() {
  const slurm = useSnapshot(hasSlurm);
  // With no pack, nothing will ever say that a host is OK.
  const noPack = useSnapshot(hasNoPack);
  // The questions of the CPUs and the GPUs go with their tiles.
  if (slurm && !noPack) return <SlurmKpis />;
  return (
    <Tiles
      tiles={[
        <IssuesKpi key="issues" />,
        ...(noPack ? [] : [<InfrastructureKpi key="infrastructure" slurm={false} />]),
      ]}
    />
  );
}
