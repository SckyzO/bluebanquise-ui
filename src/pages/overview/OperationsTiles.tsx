import { KpiCard, KpiGrid, Link } from '@sckyzo/cosmos-react';
import { Bell, CirclePlay, Layers, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useDirector } from '../../app/directorContext';
import { useRole } from '../../app/role';
import { formatWhen, formatWithinWeek, useTimeZone } from '../../app/time';
import type { Plan, Snapshot } from '../../data/model';
import { waitingForStore } from '../../data/noData';
import { fold } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { handoverOf, type HandoverCount } from '../operations/handover';
import { HandoverLine } from '../operations/HandoverBand';
import { missingLine, type Missing } from '../operations/missing';
import { hasBack } from '../operations/params';
import { nodeCount, upcomingPlans } from '../operations/planned';
import { nodesOf, oldestAge, oldestOf } from '../operations/stages';
import type { Stage } from '../operations/types';
import { useOperations, type NowData } from '../operations/useOperations';

const selectSnapshot = (s: Snapshot) => s;
const selectNow = (s: Snapshot) => s.now;

/** The band's counts the Overview's line shows, as the mockup has them: no maintenances started. */
const LINE_COUNTS: readonly HandoverCount['key'][] = ['issues', 'returned', 'notes'];

/** Now on one stage: the tile lands on the rows it counts. */
const stageHref = (stage: Stage) => `/operations?stage=${stage}`;

/**
 * The next plan of the 7 days, or the one running: "next: Sat 08:00 UTC, rack r02 firmware (32
 * nodes)". Today gives the time alone, a day within the week its weekday, 7 days on its date. A viewer gets
 * no plan reason, "next: Sat 08:00 UTC, 32 nodes": the board leaves it null, and so does the tile.
 */
function nextPlan(
  plans: readonly Plan[],
  canRead: boolean,
  now: number,
  timeZone: string | undefined
): string {
  const next = plans[0];
  if (next === undefined) return 'nothing planned';
  const nodes = nodeCount(next.hosts.length);
  const what = canRead && next.reason !== null ? `${next.reason} (${nodes})` : nodes;
  if (next.state === 'running') return `running: ${what}`;
  return `next: ${formatWithinWeek(next.startsAt, now, timeZone)}, ${what}`;
}

/**
 * A tile that counts rows of Now. While a source of the count has no fresh data, none is no zero,
 * and any other number is without what the source would add: the line says so. `unknown`: the count
 * itself cannot be said, whatever the rows are.
 */
function StageTile({
  stage,
  count,
  missing = null,
  unknown = false,
  value = count,
  intent = 'neutral',
  sub,
  ...rest
}: {
  stage: Stage;
  label: string;
  icon: LucideIcon;
  count: number;
  missing: Missing | null | undefined;
  unknown?: boolean;
  value?: string | number;
  intent?: 'neutral' | 'warning';
  sub: string | undefined;
}) {
  const isNone = missing !== null && count === 0;
  // Amber is for a source that answered and went quiet, as on the Power state tile.
  const isOld = isNone && missing.since !== null;
  return (
    <KpiCard
      {...rest}
      href={stageHref(stage)}
      value={isOld ? 'Stale' : isNone || unknown ? 'No data yet' : value}
      intent={isOld ? 'warning' : isNone || unknown ? 'neutral' : intent}
      sub={
        missing === null ? (
          sub
        ) : (
          <>
            {!isNone && sub}
            <span className="block">{missingLine(missing)}</span>
          </>
        )
      }
    />
  );
}

/**
 * The nodes in maintenance: "3 nodes" over "oldest since 06:29 (g013)". A live site counts them and
 * not the maintenances, whatever it can do: who started each one is known only once Now has read its
 * hosts, so their number would change with where the reader has been. The demo, which has every
 * host, gives the maintenances over "3 nodes, oldest since 06:29 (g013)". The oldest is known once
 * every node of them has a start.
 */
function MaintenanceTile({ ops }: { ops: NowData }) {
  const isLive = useDirector() === null;
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const maintenance = ops.stages.rows.filter((r) => r.stage === 'maintenance');
  const timed = maintenance.every(({ item }) =>
    [...item!.signals.values()].every((signal) => !signal.atIsFallback)
  );
  const oldest = timed ? oldestOf(maintenance) : null;
  const since =
    oldest === null
      ? undefined
      : `oldest since ${formatWhen(oldest.at, now, timeZone)} (${fold(oldest.hosts)})`;
  const nodes = nodesOf(maintenance);
  return (
    <StageTile
      stage="maintenance"
      label="In maintenance"
      icon={Wrench}
      count={ops.stages.counters.maintenance.count}
      missing={ops.waiting.maintenance}
      value={isLive ? nodes : undefined}
      sub={isLive ? since : [nodes, since].filter(Boolean).join(', ')}
    />
  );
}

/** With no store, nobody is on an issue and nothing is news: what is open, and in maintenance. */
function OpenTiles() {
  const ops = useOperations('today', 'cause', { watch: false });
  const { count, line } = ops.stages.counters.detected;
  return (
    <KpiGrid>
      <StageTile
        stage="detected"
        label="Issues"
        icon={Bell}
        count={count}
        missing={ops.waiting.detected}
        intent={count > 0 ? 'warning' : 'neutral'}
        sub={count === 0 ? 'no issue' : line}
      />
      <MaintenanceTile ops={ops} />
    </KpiGrid>
  );
}

/**
 * What the store adds: the band's news in one line and who is on the issues, then the returns and
 * the plans, each where the source has them.
 */
function TeamTiles() {
  const { canRead } = useRole();
  const { can } = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  const timeZone = useTimeZone();
  const ops = useOperations('today', 'cause', { watch: false });
  const handover = useMemo(
    () => handoverOf(ops.items, ops.board, snapshot),
    [ops.items, ops.board, snapshot]
  );
  const { now } = snapshot;
  const { counters, rows } = ops.stages;

  // Every issue is Detected or Taken: the Now tab's badge.
  const issues = counters.detected.count + counters.taken.count;
  const detected = rows.filter((r) => r.stage === 'detected');
  // Before the store has said who is on what, every issue is among them, and none is known to be
  // nobody's.
  const awaited = waitingForStore(can, snapshot.reads) !== null;
  const open = `${issues} ${issues === 1 ? 'issue' : 'issues'}${oldestAge(detected, now)}`;
  const plans = upcomingPlans(ops.board.plans, now);
  const planned = nextPlan(plans, canRead, now, timeZone);

  return (
    <div className="flex flex-col gap-3">
      <HandoverLine
        handover={handover}
        canRead={canRead}
        missing={ops.waiting.detected ?? null}
        only={LINE_COUNTS}
      >
        <Link href="/operations">
          Operations <span aria-hidden="true">→</span>
        </Link>
      </HandoverLine>
      <KpiGrid>
        <StageTile
          stage="detected"
          label="Issues, nobody on it"
          icon={Bell}
          count={counters.detected.count}
          missing={ops.waiting.detected}
          unknown={awaited}
          intent={counters.detected.count > 0 ? 'warning' : 'neutral'}
          sub={issues === 0 ? 'no issue' : awaited ? open : `of ${open}`}
        />
        <MaintenanceTile ops={ops} />
        {hasBack(can) && (
          <KpiCard
            label="Back in production today"
            icon={CirclePlay}
            href={stageHref('back')}
            value={counters.back.count}
            intent={counters.back.count > 0 ? 'success' : 'neutral'}
            sub={counters.back.line}
          />
        )}
        {can.plans && (
          <KpiCard
            label="Planned, next 7 days"
            icon={Layers}
            href="/operations?tab=planned"
            value={plans.length}
            sub={
              // One line, ended by an ellipsis: a plan's reason is free text up to 173 characters,
              // and the tiles of a row share a height. The title keeps the whole line.
              <span className="block truncate" title={planned}>
                {planned}
              </span>
            }
          />
        )}
      </KpiGrid>
    </div>
  );
}

/**
 * What Operations adds to the Overview, under the KPI row (spec §10): tiles, each a link to
 * Operations on what it counts, two of them, under the band's news with a store, and one more each
 * for the returns and the plans where the source has them. The values are Now's stage counters in the
 * default view (Back today from midnight in the Times zone), so a click lands on as many rows as the
 * tile says, and Planned counts the plans its tab's badge counts. On a live site, In maintenance
 * counts nodes. They read no host in maintenance: two counters are not worth two requests for each.
 */
export function OperationsTiles() {
  const { can } = useSource();
  return can.store ? <TeamTiles /> : <OpenTiles />;
}
