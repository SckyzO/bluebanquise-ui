// What the Overview's list says, as pure functions: its rows, and the links under them.
import { formatWithinWeek } from '../../app/time';
import { listOf } from '../../components/table/pageOf';
import { countText } from '../../data/clusterSize';
import type { Plan, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { waitingForStates } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { nodeCount, upcomingPlans } from '../operations/planned';
import { byLargeOrder } from '../operations/rows';
import { CARD_SET_MAX, type Row, type Stages } from '../operations/stages';
import type { NowData } from '../operations/useOperations';
import { firingAlerts } from './stats';

/** What needs someone: the rows of Now, but the returns. On a large cluster, in an order of its own. */
export function needsRows({ rows }: Stages, large: boolean): Row[] {
  const needs = rows.filter((row) => row.stage !== 'back');
  return large ? needs.sort(byLargeOrder) : needs;
}

/**
 * A maintenance with a node whose detail is not read: who started it and why are not known, so the
 * nodes of several maintenances share its row.
 */
export const isUnread = (row: Row, details: NowData['details']): boolean =>
  row.stage === 'maintenance' &&
  row.hosts.some((name) => (details.get(name)?.supervision ?? null) === null);

/** How many rows Now has once it has read the maintenances; null while the list cannot say it. */
export function countOf(rows: readonly Row[], details: NowData['details']): number | null {
  const nodes = rows.flatMap((row) => (row.stage === 'maintenance' ? row.hosts : []));
  return nodes.length > 1 && rows.some((row) => isUnread(row, details)) ? null : rows.length;
}

/** Where a click on a row leads: the panel of its issue, or Now on the maintenances it may mix. */
export const hrefOf = (row: Row, details: NowData['details']): string =>
  row.hosts.length > 1 && isUnread(row, details)
    ? '/operations?stage=maintenance'
    : // The panel opens on a node of the row, and finds the whole row from it.
      `/operations?issue=${encodeURIComponent(row.hosts[0]!)}`;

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
  const fire = count === 1 ? '1 alert fires' : `${countText(count)} alerts fire`;
  const which = count === 1 ? 'about no host' : `${countText(hostless)} of them about no host`;
  return {
    key: 'alerts',
    text: hostless === 0 ? fire : `${fire}, ${which}`,
    href: '/alerts',
    old: readRefreshError(reads.alerts, 'Alertmanager'),
  };
}

/**
 * "3 nodes in an unknown state: c[301-303]", those that no row holds: Now does not list them. Null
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
  const text = `${nodeCount(names.length)} in an unknown state`;
  return {
    key: 'unknown',
    text: set.length > CARD_SET_MAX ? text : `${text}: ${set}`,
    href: listOf(set) ?? '/hosts?state=unknown',
    old: null,
  };
}

/**
 * "Next plan: Sat 08:00 UTC, rack r02 firmware (32 nodes)", or the one running, or the one
 * that was not started, which goes first: it waits for somebody. A viewer gets no
 * plan reason, "32 nodes": the board leaves it null, and so does this.
 */
function planLink(
  plan: Plan,
  now: number,
  canRead: boolean,
  timeZone: string | undefined
): NeedsLink {
  // One that runs has taken some of its nodes: it left those that others held, or that a step failed
  // on. A viewer reads their number too.
  const taken = plan.kind === 'drain' ? (plan.drained ?? []) : plan.maintained;
  const count = plan.state === 'running' ? taken.length : plan.hosts.length;
  const nodes = count === 0 ? 'no node taken' : nodeCount(count);
  const what = canRead && plan.reason !== null ? `${plan.reason} (${nodes})` : nodes;
  return {
    key: 'plan',
    text:
      plan.state === 'running'
        ? `Plan running: ${what}`
        : plan.state === 'waiting'
          ? `Plan not started: ${what}`
          : `Next plan: ${formatWithinWeek(plan.startsAt, now, timeZone)}, ${what}`,
    href: '/operations?tab=planned',
    old: null,
  };
}

/** Under the list, one link each: every alert that fires, the nodes that no row holds, the plan. */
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
  const plans = canPlan ? upcomingPlans(ops.board.plans, snapshot.now) : [];
  const plan = plans.find((p) => p.state === 'waiting') ?? plans[0];
  return [
    alertsLink(snapshot, ops.hostless),
    unknownLink(snapshot, ops.stages),
    plan === undefined ? null : planLink(plan, snapshot.now, canRead, timeZone),
  ].filter((link) => link !== null);
}
