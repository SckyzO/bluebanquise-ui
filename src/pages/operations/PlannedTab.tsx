// The Planned tab (spec §9): the plans of a week in a calendar, colored by kind, or below md the
// plans of the next 7 days in a list; a plan opens its panel. The week (`?week=`) and the plan
// (`?plan=`) are in the URL; the calendar's Month and Day views are the tab's own, out of it.
// Times follow the Times preference: `calendar.ts` hands the calendar dates in that zone.
import {
  Badge,
  Card,
  EmptyState,
  EventCalendar,
  type CalendarEvent,
  type CalendarView,
} from '@sckyzo/cosmos-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatWhen, useTimeZone } from '../../app/time';
import type { Plan, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';
import { dayKey, mondayOf, toCalendarDate } from './calendar';
import { plannedParams } from './params';
import {
  PLAN_KIND_INTENTS,
  PLAN_KIND_LABELS,
  PLAN_STATE_LABELS,
  nodeCount,
  planName,
  upcomingPlans,
} from './planned';
import { PlanPanel } from './PlanPanel';

const selectPlans = (s: Snapshot) => s.board.plans;
const selectNow = (s: Snapshot) => s.now;

/** A plan's event in the calendar: "rack r02 firmware · 32 nodes · mlefevre". */
const planTitle = (plan: Plan) =>
  [planName(plan), nodeCount(plan.hosts.length), plan.assignee].join(' · ');

export function PlannedTab() {
  const [params, setParams] = useSearchParams();
  const { week, plan } = plannedParams(params);
  const plans = useSnapshot(selectPlans);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();

  // A default leaves the address: null removes the parameter. The other parameters stay.
  const change = (key: 'week' | 'plan', value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true }
    );

  const today = useMemo(() => toCalendarDate(now, timeZone), [now, timeZone]);
  // The Monday of the week shown: the URL's week snapped to its Monday, or the current week.
  const thisWeek = dayKey(mondayOf(dayKey(today)));
  const shownWeek = week === null ? thisWeek : dayKey(mondayOf(week));
  const shown = useMemo(() => mondayOf(shownWeek), [shownWeek]);

  // Week is the view of the URL. Month and Day open on the week shown and move a day of their own;
  // back to Week opens the week of the day they last showed.
  const [view, setView] = useState<CalendarView>('week');
  const [local, setLocal] = useState<Date | null>(null);
  // The view the calendar moves to, from its onViewChange to the render that follows: the
  // onDateChange it may send in between is for the new view.
  const switching = useRef<CalendarView | null>(null);
  useEffect(() => {
    switching.current = null;
  }, [view]);

  // A week goes in the URL as its Monday, the current one out of it; the week shown leaves the URL
  // as it is.
  const showWeek = (d: Date) => {
    const monday = dayKey(mondayOf(dayKey(d)));
    if (monday !== shownWeek) change('week', monday === thisWeek ? null : monday);
  };
  const changeView = (next: CalendarView) => {
    switching.current = next;
    if (next === 'week') showWeek(local ?? shown);
    else if (view === 'week') setLocal(shown);
    setView(next);
  };
  const changeDate = (d: Date) => {
    const to = switching.current ?? view;
    if (to !== 'week') setLocal(d);
    // Back to Week the calendar picks a week of its own (the current one, from the current month):
    // the week changeView chose stays.
    else if (switching.current === null) showWeek(d);
  };

  // A cancelled plan is not drawn; an ended or held one stays on its days.
  const events = useMemo<CalendarEvent[]>(
    () =>
      plans
        .filter((p) => p.state !== 'cancelled')
        .map((p) => ({
          id: p.id,
          title: planTitle(p),
          start: toCalendarDate(p.startsAt, timeZone),
          end: toCalendarDate(p.endsAt, timeZone),
          allDay: false,
          intent: PLAN_KIND_INTENTS[p.kind],
        })),
    [plans, timeZone]
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="hidden md:block">
        <EventCalendar
          events={events}
          view={view}
          onViewChange={changeView}
          date={view === 'week' ? shown : (local ?? shown)}
          onDateChange={changeDate}
          today={today}
          onEventClick={(e) => change('plan', e.id)}
          // The app writes its times in 24 hours, as en-GB does.
          locale="en-GB"
          labels={{ empty: (period) => `Nothing planned this ${period}` }}
        />
      </div>
      <NextDays
        plans={upcomingPlans(plans, now)}
        now={now}
        timeZone={timeZone}
        onOpen={(id) => change('plan', id)}
      />
      {plan !== null && <PlanPanel id={plan} onClose={() => change('plan', null)} />}
    </div>
  );
}

/** Below md, where a week does not fit: the plans of the next 7 days, one card each. */
function NextDays({
  plans,
  now,
  timeZone,
  onOpen,
}: {
  plans: Plan[];
  now: number;
  timeZone: string | undefined;
  onOpen(id: string): void;
}) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3 md:hidden">
      <h2 id={heading} className="text-base font-semibold">
        Next 7 days
      </h2>
      {plans.length === 0 ? (
        <EmptyState compact title="Nothing planned in the next 7 days" />
      ) : (
        <ul aria-labelledby={heading} className="flex flex-col gap-3">
          {plans.map((p) => (
            <li key={p.id}>
              <Card padding="sm" interactive>
                <div className="flex flex-col items-start gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{PLAN_KIND_LABELS[p.kind]}</Badge>
                    {p.state === 'running' && (
                      <Badge intent="brand">{PLAN_STATE_LABELS.running}</Badge>
                    )}
                  </div>
                  <button
                    type="button"
                    className="focus-visible:focus-indicator rounded text-start font-medium"
                    onClick={() => onOpen(p.id)}
                  >
                    {planName(p)}
                  </button>
                  <p className="text-sm text-(--color-text-secondary)">
                    {formatWhen(p.startsAt, now, timeZone)} to{' '}
                    {formatWhen(p.endsAt, p.startsAt, timeZone)} ·{' '}
                    <span className="font-mono">{fold(p.hosts)}</span>, {nodeCount(p.hosts.length)}{' '}
                    · {p.assignee}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
