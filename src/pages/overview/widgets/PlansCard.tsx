// The maintenances planned in the next 7 days: on a week, or in a list.
import { EmptyState } from '@sckyzo/cosmos-react';
import { CalendarCheck, Hourglass } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { useRole } from '../../../app/role';
import { formatWithinWeek, useTimeZone } from '../../../app/time';
import { NoDataYet } from '../../../components/NoDataYet';
import { Panel } from '../../../components/Panel';
import { RefreshError } from '../../../components/RefreshError';
import { WIDGET_INFO } from '../../../components/widgetLines';
import { formatDuration } from '../../../data/age';
import { countText } from '../../../data/clusterSize';
import type { Plan, Snapshot } from '../../../data/model';
import { STORE_NAME, waitingForStore } from '../../../data/noData';
import { isQuiet } from '../../../data/outages';
import { useSnapshot } from '../../../data/source';
import { noFreshDataSince } from '../../operations/missing';
import {
  PLAN_KIND_LABELS,
  PLAN_STATE_LABELS,
  dueAt,
  isIdle,
  nodeCount,
  planName,
  upcomingPlans,
} from '../../operations/planned';
import { usePlanRunner } from '../../operations/usePlanRunner';
import { useOverviewChoices } from '../overviewChoices';
import { AllOf, More } from './links';
import { planWeek, type PlanBar } from './planWeek';

const selectBoard = (s: Snapshot) => s.board;
const selectReads = (s: Snapshot) => s.reads;
const selectNow = (s: Snapshot) => s.now;

const TITLE = WIDGET_INFO.plans.title;
const PLANNED_HREF = '/operations?tab=planned';
const hrefOf = ({ id }: Plan) => `${PLANNED_HREF}&plan=${encodeURIComponent(id)}`;

const LIST_MAX = 4;
const BARS_MAX = 5;

/** The colors of the calendar of Operations. */
const KIND_INK: Record<Plan['kind'], string> = {
  maintenance: 'bg-brand-500',
  drain: 'bg-amber-500',
  update: 'bg-violet-500',
};
const inkOf = (plan: Plan) =>
  `forced-color-adjust-none ${plan.state === 'waiting' ? 'bg-red-500' : KIND_INK[plan.kind]}`;

/** Its kind, for who does not see its color; null where its name says it, which has no reason. */
const kindOf = (plan: Plan) => (plan.reason === null ? null : PLAN_KIND_LABELS[plan.kind]);

const stateOf = ({ state }: Plan) => (state === 'scheduled' ? null : PLAN_STATE_LABELS[state]);

interface Times {
  now: number;
  timeZone: string | undefined;
}

/** "Due since 08:00", or "was due to end 08:00" of one that runs; null while it is on time. */
function lateText({ state, startsAt, endsAt }: Plan, { now, timeZone }: Times): string | null {
  const when = (t: number) => formatWithinWeek(t, now, timeZone);
  if (state === 'scheduled' && startsAt <= now) return `Due since ${when(startsAt)}`;
  if (state === 'running' && endsAt <= now) return `was due to end ${when(endsAt)}`;
  return null;
}

/** Under the name of a plan in the list: "4 nodes, alice", after its state and how late it is. */
function Details({ plan, ...times }: { plan: Plan } & Times) {
  const state = [stateOf(plan), lateText(plan, times)].filter((part) => part !== null).join(', ');
  const kind = kindOf(plan);
  return (
    <>
      {state !== '' && `${state}, `}
      {kind !== null && (
        <span className="sr-only">{state === '' ? kind : kind.toLowerCase()}, </span>
      )}
      <span className="whitespace-nowrap">{nodeCount(plan.hosts.length)}</span>, {plan.assignee}
    </>
  );
}

const isWaiting = (plan: Plan) => plan.state === 'waiting';

/** The first `max` in their order, but one that was not started is never left out for another. */
function firstOf<T>(items: readonly T[], max: number, planOf: (item: T) => Plan): T[] {
  const ranked = [
    ...items.filter((item) => isWaiting(planOf(item))),
    ...items.filter((item) => !isWaiting(planOf(item))),
  ];
  const kept = new Set(ranked.slice(0, max));
  return items.filter((item) => kept.has(item));
}

function List({ plans, now, timeZone }: { plans: readonly Plan[] } & Times) {
  const left = plans.length - LIST_MAX;
  return (
    <>
      <ul
        aria-label={TITLE}
        className="grid grid-cols-[3px_minmax(6.5rem,max-content)_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm"
      >
        {firstOf(plans, LIST_MAX, (plan) => plan).map((plan) => (
          <li key={plan.id} className="col-span-3 grid grid-cols-subgrid">
            <span className={`rounded-full ${inkOf(plan)}`} />
            <span className="tabular-nums">
              <span className="block font-medium">
                {formatWithinWeek(plan.startsAt, now, timeZone)}
              </span>
              <span className="block text-xs text-(--color-text-secondary)">
                for {formatDuration(plan.endsAt - plan.startsAt)}
              </span>
            </span>
            <span className="min-w-0">
              <Link
                to={hrefOf(plan)}
                title={planName(plan)}
                className="text-brand-600 dark:text-brand-400 block truncate underline-offset-2 hover:underline"
              >
                {planName(plan)}
              </Link>
              <span className="block text-xs wrap-anywhere text-(--color-text-secondary)">
                <Details plan={plan} now={now} timeZone={timeZone} />
              </span>
            </span>
          </li>
        ))}
      </ul>
      {left > 0 && <More href={PLANNED_HREF}>{countText(left)} more</More>}
    </>
  );
}

const percent = (share: number) => `${share * 100}%`;

/** From the end of the bar, up to its start, or over it. */
const NAME_PLACE: Record<PlanBar['side'], (bar: PlanBar) => CSSProperties> = {
  // A bar has 5 px at least.
  after: ({ left, width }) => ({
    left: `calc(${percent(left)} + max(5px, ${percent(width)}))`,
    right: 0,
  }),
  before: ({ left }) => ({ left: 0, right: percent(1 - left), textAlign: 'end' }),
  on: ({ left }) => ({ left: `calc(${percent(left)} + 0.5rem)`, right: 0 }),
};

function Bar({ bar, now, timeZone }: { bar: PlanBar } & Times) {
  const { plan, left, width, side } = bar;
  const { hosts, startsAt, endsAt } = plan;
  const name = [stateOf(plan), planName(plan)].filter((part) => part !== null).join(': ');
  // What the bar shows, in words.
  const when = `${formatWithinWeek(startsAt, now, timeZone)} for ${formatDuration(endsAt - startsAt)}`;
  const said = [name, nodeCount(hosts.length), when, kindOf(plan)?.toLowerCase()]
    .filter((part) => part !== undefined)
    .join(', ');
  return (
    <li className="relative h-7 text-xs">
      <span
        className={`absolute h-full rounded-sm ${inkOf(plan)}`}
        // At the right edge, its 5 px stay in the week.
        style={{
          left: `min(${percent(left)}, 100% - 5px)`,
          width: `max(5px, ${percent(width)})`,
        }}
      />
      <span
        className="absolute flex h-full items-center px-2"
        style={{ ...NAME_PLACE[side](bar), justifyContent: side === 'before' ? 'end' : 'start' }}
      >
        <Link
          to={hrefOf(plan)}
          title={said}
          aria-label={said}
          className={`truncate underline-offset-2 hover:underline ${
            side === 'on' ? 'rounded-sm bg-(--color-bg-elevated) px-1.5 py-0.5' : ''
          }`}
        >
          {name}, {countText(hosts.length)}
        </Link>
      </span>
    </li>
  );
}

/** What was not started, which waits for somebody, or what runs or is late, or what comes next. */
function nextText(plans: readonly Plan[], times: Times): string {
  const plan = plans.find(isWaiting) ?? plans[0]!;
  const late = lateText(plan, times);
  const what = `${PLAN_KIND_LABELS[plan.kind].toLowerCase()} by ${plan.assignee}`;
  const when = (t: number) => formatWithinWeek(t, times.now, times.timeZone);
  if (isWaiting(plan)) return `Not started: ${what}, due ${when(dueAt(plan))}`;
  if (plan.state === 'running') {
    return `Running: ${what}, ${late ?? `until ${when(plan.endsAt)}`}`;
  }
  if (late !== null) return `${late}: ${what}`;
  return `Next: ${when(plan.startsAt)}, ${what}`;
}

function Timeline({ plans, ...times }: { plans: readonly Plan[] } & Times) {
  const { days, now, bars } = planWeek(plans, times.now, times.timeZone);
  const drawn = firstOf(bars, BARS_MAX, (bar) => bar.plan);
  const isHidden = plans.some((p) => isWaiting(p) && !drawn.some((bar) => bar.plan === p));
  // Without a bar, all there is starts later: the line under the week says the first one.
  const left = plans.length - Math.max(1, drawn.length);
  return (
    <>
      <div className="relative">
        <div aria-hidden="true" className="absolute inset-0 grid grid-cols-7">
          {days.map((day, i) => (
            <span
              key={day}
              className={`border-s border-(--color-border) ps-1 text-[10px] whitespace-nowrap sm:ps-1.5 sm:text-xs ${
                i === 0 ? 'font-semibold' : 'text-(--color-text-secondary)'
              }`}
            >
              {day}
            </span>
          ))}
        </div>
        <span
          aria-hidden="true"
          className="absolute top-5 bottom-0 border-s-2 border-red-500"
          style={{ left: percent(now) }}
        />
        <div className="min-h-14 pt-6">
          {drawn.length > 0 && (
            <ul aria-label={TITLE} className="flex flex-col gap-1.5 pb-1.5">
              {drawn.map((bar) => (
                <Bar key={bar.plan.id} bar={bar} {...times} />
              ))}
            </ul>
          )}
        </div>
      </div>
      {(left === 0 || drawn.length === 0 || isHidden) && (
        <p className="mt-2.5 text-xs wrap-anywhere text-(--color-text-secondary)">
          {nextText(plans, times)}
        </p>
      )}
      {left > 0 && <More href={PLANNED_HREF}>{countText(left)} more</More>}
    </>
  );
}

/** What the store says of the plans, and what it has not said. */
function usePlans() {
  const board = useSnapshot(selectBoard);
  const { board: read } = useSnapshot(selectReads);
  const { user } = useRole();
  // After another login, the board is the one of who was there before until the store has answered:
  // it may hold reasons that this reader does not get.
  const isMine = board.me.user === user;
  const { failure } = read;
  const isSilent = failure !== null && (failure.unsure || isQuiet(failure));
  return {
    plans: isMine ? board.plans : [],
    unanswered: isMine ? waitingForStore({ board: read }) : { read, source: STORE_NAME },
    silentSince: isSilent ? read.asOf : null,
  };
}

export function PlansCard() {
  const { plans: all, unanswered, silentSince } = usePlans();
  const runner = usePlanRunner();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { forms } = useOverviewChoices();
  const plans = upcomingPlans(all, now);
  const nodes = new Set(plans.flatMap((plan) => plan.hosts)).size;
  const silence =
    silentSince === null ? null : noFreshDataSince(STORE_NAME, silentSince, now, timeZone);
  const Form = forms.plans === 'list' ? List : Timeline;

  const body = () => {
    if (unanswered !== null) return <NoDataYet waiting={unanswered} />;
    if (plans.length > 0) {
      return (
        <>
          <Form plans={plans} now={now} timeZone={timeZone} />
          {silence !== null && (
            <p className="mt-2.5 text-xs text-(--color-text-secondary)">{silence}.</p>
          )}
          {runner !== null && isIdle(runner) && (
            <RefreshError
              what="BBUI does not run the plans at the moment"
              error={runner.fault?.why ?? 'No BBUI server is at work on them.'}
              className="mt-2.5"
            />
          )}
        </>
      );
    }
    // None in an old answer is not none now.
    if (silence !== null) return <EmptyState compact icon={Hourglass} title={silence} />;
    return <EmptyState compact icon={CalendarCheck} title="Nothing planned in 7 days" />;
  };

  return (
    <Panel
      title={TITLE}
      sub={
        plans.length === 0
          ? 'The next 7 days'
          : `${countText(plans.length)} in the next 7 days, ${nodeCount(nodes)}`
      }
      fill
      action={<AllOf href={PLANNED_HREF}>Planned</AllOf>}
    >
      {body()}
    </Panel>
  );
}
