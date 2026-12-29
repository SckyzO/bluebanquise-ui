// What the Overview's list says, as pure functions: its rows, and the links under them.
import { formatWithinWeek } from '../../app/time';
import { listOf } from '../../components/table/pageOf';
import type { Plan, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { waitingForStates } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { nodeCount, upcomingPlans } from '../operations/planned';
import { STAGE_ORDER, byDefaultOrder } from '../operations/rows';
import { CARD_SET_MAX, type Row, type Stages } from '../operations/stages';
import type { NowData } from '../operations/useOperations';
import { firingAlerts } from './stats';

const holdsRacks = (row: Row) => row.item !== null && row.item.racks.length > 0;

/** The whole racks first, whoever is on them, then as Now, but the most nodes before the oldest. */
function byLargeOrder(a: Row, b: Row): number {
  return (
    Number(holdsRacks(b)) - Number(holdsRacks(a)) ||
    STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
    (a.item?.rank ?? 0) - (b.item?.rank ?? 0) ||
    b.hosts.length - a.hosts.length ||
    byDefaultOrder(a, b)
  );
}

/** What needs someone: the rows of Now, but the returns. On a large cluster, in an order of its own. */
export function needsRows({ rows }: Stages, large: boolean): Row[] {
  const needs = rows.filter((row) => row.stage !== 'back');
  return large ? needs.sort(byLargeOrder) : needs;
}

/** A line under the list, and where it leads. */
export interface NeedsLink {
  key: 'alerts' | 'unknown' | 'plan';
  text: string;
  href: string;
  /** Why what it says is old, null while it is not. */
  old: string | null;
}

/** "9 alerts fire, 1 of them about no host"; null with none, and before Alertmanager has answered. */
function alertsLink({ alerts, reads }: Snapshot, hostless: number): NeedsLink | null {
  const count = firingAlerts(alerts).length;
  if (count === 0 || reads.alerts.asOf === null) return null;
  const fire = count === 1 ? '1 alert fires' : `${count} alerts fire`;
  const which = count === 1 ? 'about no host' : `${hostless} of them about no host`;
  return {
    key: 'alerts',
    text: hostless === 0 ? fire : `${fire}, ${which}`,
    href: '/alerts',
    old: readRefreshError(reads.alerts, 'Alertmanager'),
  };
}

/**
 * "3 nodes with no fresh data: c[301-303]", those that no row holds: Now does not list them. Null
 * with none, and while the packs have not said the state of the others.
 */
function unknownLink(snapshot: Snapshot, { rows }: Stages): NeedsLink | null {
  if (waitingForStates(snapshot) !== null) return null;
  const listed = new Set(rows.flatMap((row) => row.hosts));
  const names = snapshot.hosts
    .filter((h) => h.fed === 'unknown' && !listed.has(h.name))
    .map((h) => h.name);
  if (names.length === 0) return null;
  const set = fold(names);
  const text = `${nodeCount(names.length)} with no fresh data`;
  return {
    key: 'unknown',
    text: set.length > CARD_SET_MAX ? text : `${text}: ${set}`,
    href: listOf(set) ?? '/hosts?state=unknown',
    old: null,
  };
}

/**
 * "Next plan: Sat 08:00 UTC, rack r02 firmware (32 nodes)", or the one running. A viewer gets no
 * plan reason, "32 nodes": the board leaves it null, and so does this.
 */
function planLink(
  plan: Plan,
  now: number,
  canRead: boolean,
  timeZone: string | undefined
): NeedsLink {
  const nodes = nodeCount(plan.hosts.length);
  const what = canRead && plan.reason !== null ? `${plan.reason} (${nodes})` : nodes;
  return {
    key: 'plan',
    text:
      plan.state === 'running'
        ? `Plan running: ${what}`
        : `Next plan: ${formatWithinWeek(plan.startsAt, now, timeZone)}, ${what}`,
    href: '/operations?tab=planned',
    old: null,
  };
}

/** What is in no row, one link each: the alerts, the nodes that nobody knows the state of, the plan. */
export function needsLinks({
  snapshot,
  ops,
  canPlan,
  canRead,
  timeZone,
}: {
  snapshot: Snapshot;
  ops: NowData;
  /** The site has plans. */
  canPlan: boolean;
  canRead: boolean;
  timeZone: string | undefined;
}): NeedsLink[] {
  const plan = canPlan ? upcomingPlans(ops.board.plans, snapshot.now)[0] : undefined;
  return [
    alertsLink(snapshot, ops.hostless),
    unknownLink(snapshot, ops.stages),
    plan === undefined ? null : planLink(plan, snapshot.now, canRead, timeZone),
  ].filter((link) => link !== null);
}
