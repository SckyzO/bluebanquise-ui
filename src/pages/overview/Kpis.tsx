import { Activity, Bell, CircleCheck, Cpu, Server, Siren } from 'lucide-react';
import { useMemo, type ComponentType, type ReactNode } from 'react';
import { usePageAccess } from '../../app/pages';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { freshness } from '../../components/freshness';
import { RefreshError } from '../../components/RefreshError';
import { listOf } from '../../components/table/pageOf';
import { useWindow } from '../../components/table/widths';
import { useConfig } from '../../config';
import { formatDuration } from '../../data/age';
import { countText } from '../../data/clusterSize';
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
import { useSizeClass } from '../../data/useSizeClass';
import { missingLine } from '../operations/missing';
import { nodesOf, oldestAge, oldestOf } from '../operations/stages';
import { notReadText, STALE } from '../slurm/selectors';
import { useAllocated } from './allocated';
import { ChartTile } from './ChartTile';
import { Failure } from './MetricKpi';
import { AgesChart, AlertsChart, HostsChart, JobsChart, RacksChart, WordLine } from './mixedCharts';
import { useNowData } from './nowData';
import { isCompact, useOverviewChoices } from './overviewChoices';
import { firingAlerts } from './stats';
import { Legend, Mark, TileMeter } from './TileBar';
import { computeOf, infrastructureOf, type ComputeCounts, type RedRule } from './tileCounts';
import {
  alertParts,
  alertsLine,
  computeParts,
  cpuParts,
  criticalLine,
  infrastructureParts,
  issueParts,
  jobParts,
  jobStates,
  wordOf,
  type TilePart,
} from './tileParts';
import { NestedRings } from './TileRing';
import { ringSize, rowsOf, type TileShape } from './tileRows';
import {
  alertsState,
  areAlertsSure,
  areIssuesSure,
  computeState,
  hasEveryAlert,
  infrastructureState,
  isComputeSure,
  isInfrastructureSure,
  issuesState,
  type TileState,
} from './tileStates';
import type { Tile } from './useTile';

const selectHosts = (s: Snapshot) => s.hosts;
const selectReads = (s: Snapshot) => s.reads;
const selectNow = (s: Snapshot) => s.now;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectJobCounts = (s: Snapshot) => s.jobCounts;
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

/** Why the page cannot say which alerts fire yet; null once it can. */
const waitingForAlerts = ({ reads: { alerts } }: Snapshot): string | null =>
  alerts.asOf === null ? noDataText({ read: alerts, source: 'Alertmanager' }) : null;

/** A tile with no number, and no chart: amber is for a source that answered and went quiet. */
const missing = (waiting: string | null, old: string | null) =>
  waiting !== null
    ? { value: 'No data yet', sub: waiting }
    : old !== null
      ? { value: 'Stale', intent: 'warning' as const, sub: old }
      : null;

/**
 * The state that fills a tile, null for one left as it is: the choice of the reader decides which
 * tiles are. None with another style of the node map than the default one, chosen to do without
 * these colors.
 */
function useFill(): (tile: 'alerts' | 'other', state: TileState | null) => TileState | null {
  const { tilesColor } = useOverviewChoices();
  const isDefault = useNodeMapStyle().style.preset === 'bluebanquise';
  return (tile, state) =>
    isDefault && (tilesColor === 'all' || tilesColor === tile) ? state : null;
}

type TileProps = { shape: TileShape };

/**
 * The issues that nobody is on, as Now counts them: its Detected stage, where the tile leads. While a
 * source of the count has no fresh data, none is no zero, and any other number is without what the
 * source would add: the line says so.
 */
function IssuesTile({ shape }: TileProps) {
  const { phone } = useWindow();
  const { stages, waiting } = useNowData();
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const isSure = useSnapshot(areIssuesSure);
  const fill = useFill();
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
  const nodes = `${nodesOf(detected)}${oldestAge(detected, now)}`;
  const oldest = oldestOf(detected);
  const line =
    issues === 0
      ? 'no issue'
      : awaited
        ? `${countText(issues)} ${issues === 1 ? 'issue' : 'issues'}. ${nodes}`
        : count === 0
          ? 'all taken'
          : phone
            ? `nobody on it${oldest === null ? '' : `, ${formatDuration(now - oldest.at)}`}`
            : nodes;
  const hasNumber = !isNone && !awaited;
  const parts = hasNumber ? issueParts(rows) : undefined;
  const mixed = shape.look === 'mixed' ? parts : undefined;
  return (
    <ChartTile
      label={phone ? 'Issues' : 'Issues, nobody on it'}
      name="Issues, nobody on it"
      icon={Bell}
      href="/operations?stage=detected"
      value={isOld ? 'Stale' : hasNumber ? countText(count) : 'No data yet'}
      intent={isOld || (hasNumber && count > 0) ? 'warning' : 'neutral'}
      state={fill('other', issuesState(hasNumber ? count : null, isSure && source === null))}
      sub={
        <>
          {!isNone && (
            <span className="block">
              {mixed?.length ? <WordLine parts={mixed} line={line} /> : line}
            </span>
          )}
          {source !== null && <span className="block">{missingLine(source)}</span>}
        </>
      }
      parts={parts}
      chart={mixed && <AgesChart parts={mixed} rows={rows.filter((r) => r.stage !== 'back')} />}
      shape={shape}
    />
  );
}

/**
 * Those that fire, silenced and inhibited ones left out. Not filled, it has no color.
 */
function AlertsTile({ shape }: TileProps) {
  const alerts = useSnapshot(selectAlerts);
  const reads = useSnapshot(selectReads);
  const { phone } = useWindow();
  const { hostless } = useNowData();
  const isSure = useSnapshot(areAlertsSure);
  const hasEvery = useSnapshot(hasEveryAlert);
  const fill = useFill();
  const none = missing(useSnapshot(waitingForAlerts), null);
  const firing = useMemo(() => firingAlerts(alerts), [alerts]);
  const parts = none === null ? alertParts(firing) : undefined;
  const mixed = shape.look === 'mixed' ? parts : undefined;
  const line = phone ? criticalLine(firing) : alertsLine(alerts, hostless);
  return (
    <ChartTile
      label="Firing alerts"
      icon={Siren}
      href="/alerts"
      value={none?.value ?? countText(firing.length)}
      state={fill('alerts', alertsState(firing, isSure && none === null, hasEvery))}
      sub={
        none?.sub ?? (
          <>
            {mixed?.length ? <WordLine parts={mixed} line={line} /> : line}
            <RefreshError error={readRefreshError(reads.alerts, 'Alertmanager')} />
          </>
        )
      }
      parts={parts}
      chart={mixed && <AlertsChart parts={mixed} />}
      shape={shape}
    />
  );
}

/** "rack r05 down" for a rack that is out as a whole, or "1 down". */
function computeWord(part: TilePart, { line }: ComputeCounts): string {
  const racks = line.replace(/ (is|are) down$/, ' down');
  return part.label === 'Down' && racks !== line ? racks : wordOf(part);
}

function ComputeTile({ shape }: TileProps) {
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const none = missing(useSnapshot(waitingForDown), useSnapshot(oldSlurm));
  const { percent, rack, whole } = useRedRule();
  const counts = useMemo(
    () => computeOf(hosts, { percent, rack, whole }),
    [hosts, percent, rack, whole]
  );
  const isSure = useSnapshot(isComputeSure);
  const fill = useFill();
  const canOpen = usePageAccess()('/slurm') === 'open';
  const parts = none === null ? computeParts(counts) : undefined;
  const mixed = shape.look === 'mixed' ? parts : undefined;
  // What calls for someone first; the number has those that work.
  const words = mixed?.filter((part) => part.label !== 'Working').reverse();
  return (
    <ChartTile
      // In a narrow tile the long label takes two lines, and the number is lower than the others.
      label={shape.narrow ? 'Compute' : 'Compute in production'}
      name="Compute in production"
      icon={CircleCheck}
      href={canOpen ? '/slurm' : '/hosts'}
      value={none?.value ?? `${countText(counts.production)} / ${countText(counts.total)}`}
      intent={none === null ? (counts.red ? 'danger' : 'neutral') : none.intent}
      state={fill('other', computeState(counts, isSure && none === null))}
      sub={
        <>
          {words?.length ? (
            <WordLine parts={words} line={counts.line} say={(part) => computeWord(part, counts)} />
          ) : (
            (none?.sub ?? counts.line)
          )}
          {none === null && <RefreshError error={readRefreshError(reads.slurmSummary, 'Slurm')} />}
        </>
      }
      parts={parts}
      chart={mixed && <RacksChart parts={mixed} hosts={hosts} />}
      shape={shape}
    />
  );
}

/** The hosts that are no node of Slurm; every host of a site without Slurm. */
function InfrastructureTile({ shape }: TileProps) {
  const { phone } = useWindow();
  const slurm = useSnapshot(hasSlurm);
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const none = missing(useSnapshot(waitingForInfrastructure), null);
  const { percent, rack, whole } = useRedRule();
  const counts = useMemo(
    () => infrastructureOf(hosts, slurm, { percent, rack, whole }, phone),
    [hosts, slurm, percent, rack, whole, phone]
  );
  const isSure = useSnapshot(isInfrastructureSure);
  const fill = useFill();
  const { notOk } = counts;
  const href =
    none !== null || notOk.length === 0
      ? '/hosts'
      : (listOf(fold(notOk)) ?? '/hosts?state=error,maintenance,unknown');
  const name = slurm ? 'Infrastructure OK' : 'Hosts OK';
  const parts = none === null ? infrastructureParts(counts) : undefined;
  const mixed = shape.look === 'mixed' ? parts : undefined;
  const worst = mixed?.find((part) => part.label !== 'OK');
  return (
    <ChartTile
      label={slurm && phone ? 'Infra OK' : name}
      name={name}
      icon={Server}
      href={href}
      value={none?.value ?? `${countText(counts.ok)} / ${countText(counts.total)}`}
      intent={none === null && counts.red ? 'danger' : 'neutral'}
      state={fill('other', infrastructureState(counts, isSure && none === null))}
      sub={
        <>
          {worst === undefined ? (
            (none?.sub ?? counts.line)
          ) : (
            <span className="flex items-baseline gap-1">
              <Mark tone={worst.tone} shape={worst.shape} />
              <span className="min-w-0">{counts.line}</span>
            </span>
          )}
          {none === null &&
            SUMMARY_READS.map(({ key, source }) => (
              <RefreshError key={key} error={readRefreshError(reads[key], source)} />
            ))}
        </>
      }
      parts={parts}
      chart={
        mixed && <HostsChart parts={mixed} hosts={hosts} slurm={slurm} narrow={shape.narrow} />
      }
      shape={shape}
    />
  );
}

/** From the text of Slurm's summary, which every role reads: the jobs themselves are an operator's. */
function JobsTile({ shape }: TileProps) {
  const jobs = useSnapshot(selectJobCounts);
  const reads = useSnapshot(selectReads);
  const waiting = useSnapshot(waitingForNodes);
  const old = useSnapshot(oldJobs);
  const canOpen = usePageAccess()('/slurm') === 'open';
  // The pack that says why it cannot read Slurm did answer.
  const none = missing(old === null ? waiting : null, old);
  const line =
    jobs === null ? 'Slurm does not count its jobs' : `${countText(jobs.pending)} pending`;
  const parts = none === null && jobs !== null ? jobParts(jobs) : undefined;
  const mixed = shape.look === 'mixed' ? parts : undefined;
  return (
    <ChartTile
      label="Jobs running"
      icon={Activity}
      href={canOpen ? '/slurm' : undefined}
      value={none?.value ?? (jobs === null ? 'No data' : countText(jobs.running))}
      intent={none?.intent}
      sub={
        none?.sub ?? (
          <>
            {jobs !== null && mixed ? (
              <WordLine
                parts={jobStates(jobs)}
                line={line}
                // The number has those that run.
                say={(part) => (part.label === 'Running' ? 'running' : wordOf(part))}
              />
            ) : (
              line
            )}
            <RefreshError error={readRefreshError(reads.slurmSummary, 'Slurm')} />
          </>
        )
      }
      parts={parts}
      chart={mixed && <JobsChart parts={mixed} />}
      shape={shape}
    />
  );
}

/** What a tile says for the CPUs or the GPUs: whole percents, "No data" after a failure, or a dash. */
const numberOf = ({ valueError, last }: Tile): string =>
  valueError !== null ? 'No data' : last === undefined ? '—' : `${Math.round(last)}\u00a0%`;

/** `sub`, while there is a number, then why one is missing or old, once for the same reason. */
function AllocatedNotes({ tiles, sub }: { tiles: readonly Tile[]; sub: string | null }) {
  const once = (texts: (string | null)[]) => [...new Set(texts.filter((text) => text !== null))];
  const silent = tiles.find((tile) => tile.silent && tile.valueError === null);
  return (
    <>
      {sub !== null && tiles.some((tile) => tile.last !== undefined) && (
        <span className="block">{sub}</span>
      )}
      {silent && <span className="block">{silent.refused ? 'No sample' : 'No sample now'}</span>}
      {once(tiles.map((tile) => tile.valueError)).map((message) => (
        <Failure key={message} title="The query failed" message={message} />
      ))}
      {once(tiles.map((tile) => tile.refreshError)).map((error) => (
        <RefreshError key={error} error={error} />
      ))}
    </>
  );
}

/** Two halves of a tile: a drawing, whose words are said together elsewhere. */
function Halves({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
      {children}
    </span>
  );
}

/**
 * The CPUs and the GPUs that Slurm has given to jobs, two numbers in one tile. It leads nowhere, and
 * the expressions are beside the curves of Load and power.
 */
function AllocatedTile({ shape }: TileProps) {
  const { phone } = useWindow();
  const allocated = useAllocated();
  const cpu = allocated.cpu.now;
  const gpu = allocated.gpu.now;
  const base = { icon: Cpu, loading: cpu.pending || gpu.pending, shape };
  const sub = 'given to jobs by Slurm';
  // Neither the number of the GPUs nor the range of the page has a point: a cluster without any has
  // no series. Both numbers while the first answers are pending and after a failure.
  if (gpu.absent) {
    return (
      <ChartTile
        {...base}
        label={phone ? 'Allocated' : 'CPU allocated'}
        name="CPU allocated"
        value={numberOf(cpu)}
        sub={<AllocatedNotes tiles={[cpu]} sub={sub} />}
        parts={cpu.last === undefined ? undefined : cpuParts(cpu.last)}
      />
    );
  }
  const both = [
    { name: 'CPU', tone: 'cpu', tile: cpu },
    { name: 'GPU', tone: 'gpu', tile: gpu },
  ] as const;
  const known = both.some(({ tile }) => tile.last !== undefined);
  const isRing = shape.look === 'rings';
  const shareOf = ({ last }: Tile) => (last === undefined ? null : Math.round(last));
  const words = both.flatMap(({ name, tone, tile }): TilePart[] => {
    const value = shareOf(tile);
    return value === null ? [] : [{ label: name, value, tone, shape: 'square', unit: '%' }];
  });
  return (
    <ChartTile
      {...base}
      label={phone ? 'Allocated' : shape.narrow ? 'CPU, GPU allocated' : 'CPU and GPU allocated'}
      value={
        <>
          <Halves>
            {both.map(({ name, tile }) => (
              // Under its number where a third of the page has no room beside it.
              <span key={name} className="flex flex-wrap items-baseline gap-x-1.5">
                <span>{numberOf(tile)}</span>
                {!shape.narrow && (
                  <span className="text-sm font-medium tracking-normal text-(--color-text-secondary)">
                    {name}
                  </span>
                )}
              </span>
            ))}
          </Halves>
          <span className="sr-only">
            {both.map(({ name, tile }) => `${name} ${numberOf(tile)}`).join(', ')}
          </span>
        </>
      }
      sub={
        <>
          {shape.narrow && (
            <Halves>
              {both.map(({ name }) => (
                <span key={name}>{name}</span>
              ))}
            </Halves>
          )}
          <AllocatedNotes tiles={[cpu, gpu]} sub={shape.narrow ? null : sub} />
          {isRing && shape.beside && known && (
            <span className="mt-2 block min-h-8">
              <Legend
                bare
                layout="column"
                parts={[
                  { label: 'CPU, outside', value: 0, tone: 'cpu', shape: 'square' },
                  { label: 'GPU, inside', value: 0, tone: 'gpu', shape: 'square' },
                ]}
              />
            </span>
          )}
        </>
      }
      chart={
        known &&
        (isRing ? (
          <span className="flex items-center gap-3">
            <NestedRings cpu={shareOf(cpu)} gpu={shareOf(gpu)} size={ringSize(shape)} />
            {/* Narrow, the names are under the numbers. */}
            {!shape.beside && !shape.narrow && <Legend parts={words} layout="column" />}
          </span>
        ) : (
          <Halves>
            {both.map(({ name, tone, tile }) => (
              <span key={name}>
                {tile.last !== undefined && (
                  <TileMeter value={Math.round(tile.last)} tone={tone} free={shape.legend} />
                )}
              </span>
            ))}
          </Halves>
        ))
      }
    />
  );
}

/** What each tile needs of the site, in the order of the page: what calls for someone comes first. */
const TILES: readonly {
  key: string;
  Tile: ComponentType<TileProps>;
  needs?: 'hosts' | 'slurm' | 'allocated';
}[] = [
  { key: 'issues', Tile: IssuesTile },
  { key: 'alerts', Tile: AlertsTile },
  { key: 'infrastructure', Tile: InfrastructureTile, needs: 'hosts' },
  { key: 'compute', Tile: ComputeTile, needs: 'slurm' },
  { key: 'jobs', Tile: JobsTile, needs: 'slurm' },
  { key: 'allocated', Tile: AllocatedTile, needs: 'allocated' },
];

/** The state of the cluster in six numbers, fewer on a site that lacks a source of one. */
export function Kpis() {
  const large = useSizeClass() === 'large';
  // With no pack, nothing will ever say that a host is OK.
  const noPack = useSnapshot(hasNoPack);
  const slurm = useSnapshot(hasSlurm);
  const hosts = !useSnapshot(hasNodesAlone) && !noPack;
  const window = useWindow();
  const { look, cpuGpuTile } = useOverviewChoices();
  // A phone draws the same tiles whatever the look.
  const allocated = slurm && cpuGpuTile && (window.phone || !isCompact(look));
  const has = { hosts, slurm, allocated };
  const tiles = TILES.filter(({ needs }) => needs === undefined || has[needs]);
  const count = tiles.length;
  const { perRow, shape } = rowsOf({ count, look, large, ...window });
  // Two or three a row, of six columns, so that the last row shares its width.
  const columns = perRow > 3 ? perRow : 6;
  const last = count % perRow || perRow;
  return (
    <div
      data-tiles
      // A sheet of paper has no room for a row of six, whatever the window it is printed from.
      className={`grid print:grid-cols-3! ${shape.narrow ? 'gap-2.5' : 'gap-4'}`}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {tiles.map(({ key, Tile }, index) => (
        <div
          key={key}
          className="grid min-w-0 grid-cols-1 print:col-auto!"
          style={{ gridColumn: `span ${columns / (index < count - last ? perRow : last)}` }}
        >
          <Tile shape={shape} />
        </div>
      ))}
    </div>
  );
}
