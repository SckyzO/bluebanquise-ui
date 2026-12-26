import { KpiCard, KpiGrid, Link } from '@sckyzo/cosmos-react';
import { Bell, CirclePlay, Layers, Wrench } from 'lucide-react';
import { useMemo } from 'react';
import { useRole } from '../../app/role';
import { formatWhen, formatWithinWeek, useTimeZone } from '../../app/time';
import type { Plan, Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { fold } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { handoverOf, type HandoverCount } from '../operations/handover';
import { HandoverLine } from '../operations/HandoverBand';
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
 * The maintenances: "3 nodes, oldest since 06:29 (g013)". The oldest is known once every node of
 * them has a start, and there is no zero before Supervision answers.
 */
function MaintenanceTile({ ops }: { ops: NowData }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { counters, rows } = ops.stages;
  const maintenance = rows.filter((r) => r.stage === 'maintenance');
  const timed = maintenance.every(({ item }) =>
    [...item!.signals.values()].every((signal) => !signal.atIsFallback)
  );
  const oldest = timed ? oldestOf(maintenance) : null;
  const since =
    oldest === null
      ? ''
      : `, oldest since ${formatWhen(oldest.at, now, timeZone)} (${fold(oldest.hosts)})`;
  const { count } = counters.maintenance;
  const waiting = count === 0 ? ops.waiting.maintenance : null;
  return (
    <KpiCard
      label="In maintenance"
      icon={Wrench}
      href={stageHref('maintenance')}
      value={waiting ? 'No data yet' : count}
      sub={waiting ? noDataText(waiting) : nodesOf(maintenance) + since}
    />
  );
}

function OperationsLink() {
  return (
    <Link href="/operations">
      Operations <span aria-hidden="true">→</span>
    </Link>
  );
}

/** With no store, nobody is on an issue and nothing is news: what is open, and in maintenance. */
function OpenTiles() {
  const ops = useOperations('today', 'cause', { watch: false });
  const { count, line } = ops.stages.counters.detected;
  const waiting = count === 0 ? ops.waiting.detected : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end text-sm">
        <OperationsLink />
      </div>
      <KpiGrid>
        <KpiCard
          label="Issues"
          icon={Bell}
          href={stageHref('detected')}
          value={waiting ? 'No data yet' : count}
          intent={count > 0 ? 'warning' : 'neutral'}
          sub={waiting ? noDataText(waiting) : count === 0 ? 'no issue' : line}
        />
        <MaintenanceTile ops={ops} />
      </KpiGrid>
    </div>
  );
}

/** What the store adds: the band's news in one line, who is on the issues, the returns, the plans. */
function TeamTiles() {
  const { canRead } = useRole();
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
  const plans = upcomingPlans(ops.board.plans, now);
  const planned = nextPlan(plans, canRead, now, timeZone);

  return (
    <div className="flex flex-col gap-3">
      <HandoverLine handover={handover} canRead={canRead} only={LINE_COUNTS}>
        <OperationsLink />
      </HandoverLine>
      <KpiGrid>
        <KpiCard
          label="Issues, nobody on it"
          icon={Bell}
          href={stageHref('detected')}
          value={counters.detected.count}
          intent={counters.detected.count > 0 ? 'warning' : 'neutral'}
          sub={
            issues === 0
              ? 'no issue'
              : `of ${issues} ${issues === 1 ? 'issue' : 'issues'}${oldestAge(detected, now)}`
          }
        />
        <MaintenanceTile ops={ops} />
        <KpiCard
          label="Back in production today"
          icon={CirclePlay}
          href={stageHref('back')}
          value={counters.back.count}
          intent={counters.back.count > 0 ? 'success' : 'neutral'}
          sub={counters.back.line}
        />
        <KpiCard
          label="Planned, next 7 days"
          icon={Layers}
          href="/operations?tab=planned"
          value={plans.length}
          sub={
            // One line, ended by an ellipsis: a plan's reason is free text up to 173 characters, and
            // the tiles of a row share a height. The title keeps the whole line.
            <span className="block truncate" title={planned}>
              {planned}
            </span>
          }
        />
      </KpiGrid>
    </div>
  );
}

/**
 * What Operations adds to the Overview, under the KPI row (spec §10): tiles, each a link to
 * Operations on what it counts, two of them, or four under the band's news with a store. The values
 * are Now's stage counters in the default view (Back today from midnight in the Times zone), so a
 * click lands on as many rows as the tile says, and Planned counts the plans its tab's badge counts.
 * They read no host in maintenance: two counters are not worth two requests for each. The hosts
 * whose detail nothing else has read count as one maintenance, which Now may then split by who
 * started it.
 */
export function OperationsTiles() {
  const { can } = useSource();
  return can.store ? <TeamTiles /> : <OpenTiles />;
}
