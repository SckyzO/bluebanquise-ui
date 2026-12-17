import { KpiCard, KpiGrid, Link } from '@sckyzo/cosmos-react';
import { Bell, CirclePlay, Layers, Wrench } from 'lucide-react';
import { useMemo } from 'react';
import { useRole } from '../../app/role';
import { formatWhen, formatWithinWeek, useTimeZone } from '../../app/time';
import type { Plan, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';
import { handoverOf, type HandoverCount } from '../operations/handover';
import { HandoverLine } from '../operations/HandoverBand';
import { nodeCount, upcomingPlans } from '../operations/planned';
import { nodesOf, oldestAge, oldestOf } from '../operations/stages';
import type { Stage } from '../operations/types';
import { useOperations } from '../operations/useOperations';

const selectSnapshot = (s: Snapshot) => s;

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
 * What Operations adds to the Overview, under the KPI row (spec §10): the band's news in one line,
 * then four tiles, each a link to Operations on what it counts. The values are Now's stage
 * counters in the default view (Back today from midnight in the Times zone), so a click lands on
 * as many rows as the tile says, and Planned counts the plans its tab's badge counts.
 */
export function OperationsTiles() {
  const { canAct: canRead } = useRole();
  const snapshot = useSnapshot(selectSnapshot);
  const timeZone = useTimeZone();
  const ops = useOperations('today', 'cause');
  const handover = useMemo(
    () => handoverOf(ops.items, ops.board, snapshot),
    [ops.items, ops.board, snapshot]
  );
  const { now } = snapshot;
  const { counters, rows } = ops.stages;

  // Every issue is Detected or Taken: the Now tab's badge.
  const issues = counters.detected.count + counters.taken.count;
  const detected = rows.filter((r) => r.stage === 'detected');
  const maintenance = rows.filter((r) => r.stage === 'maintenance');
  const oldestMaintenance = oldestOf(maintenance);
  const plans = upcomingPlans(ops.board.plans, now);
  const planned = nextPlan(plans, canRead, now, timeZone);

  return (
    <div className="flex flex-col gap-3">
      <HandoverLine handover={handover} canRead={canRead} only={LINE_COUNTS}>
        <Link href="/operations">
          Operations <span aria-hidden="true">→</span>
        </Link>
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
        <KpiCard
          label="In maintenance"
          icon={Wrench}
          href={stageHref('maintenance')}
          value={counters.maintenance.count}
          sub={
            nodesOf(maintenance) +
            (oldestMaintenance === null
              ? ''
              : `, oldest since ${formatWhen(oldestMaintenance.at, now, timeZone)} (${fold(oldestMaintenance.hosts)})`)
          }
        />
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
