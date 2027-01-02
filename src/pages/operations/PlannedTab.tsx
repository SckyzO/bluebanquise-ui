// The Planned tab: the plans of a week in a calendar, colored by kind, or below md the
// plans of the next 7 days in a list; a plan opens its panel, and for an operator an empty slot
// opens the plan dialog at its time. The week (`?week=`) and the plan (`?plan=`) are in the URL;
// the calendar's Month and Day views are the tab's own, out of it.
// Times follow the Times preference: the calendar draws in that zone.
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
import { useRole } from '../../app/role';
import { formatWhen, pickerDay, useTimeZone, zoneSuffix } from '../../app/time';
import { withChanges } from '../../app/withParams';
import { breakable } from '../../components/breakable';
import type { Plan } from '../../data/model';
import { fold } from '../../data/nodeset';
import { selectNow, selectPlans, useSnapshot } from '../../data/source';
import { dayKey, momentOf, mondayOf } from './calendar';
import { plannedParams } from './params';
import { NotStarted } from './NotStarted';
import { PlanDialog } from './PlanDialog';
import { atDefaultHour } from './planForm';
import {
  PLAN_KIND_INTENTS,
  PLAN_KIND_LABELS,
  PLAN_STATE_LABELS,
  eventTitle,
  nodeCount,
  planIntent,
  planName,
  shortSet,
  upcomingPlans,
} from './planned';
import { DrawerSlot } from '../../components/AppDrawer';
import { useDrawerWidths } from '../../components/drawerWidths';
import { PlanPanel } from './PlanPanel';
import { PlanRunnerBanner } from './PlanRunnerBanner';

/** Whether two days, `YYYY-MM-DD`, are in the same month. */
const sameMonth = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7);

/**
 * When a plan runs, its start without the zone the end says once: "12 Dec 08:00 to 12:00 UTC", or
 * "12 Dec 22:00 to 13 Dec 02:00 UTC" across midnight.
 */
function windowOf(plan: Plan, now: number, timeZone: string | undefined): string {
  const start = formatWhen(plan.startsAt, now, timeZone);
  const end = formatWhen(plan.endsAt, plan.startsAt, timeZone);
  return `${start.slice(0, start.length - zoneSuffix(timeZone).length)} to ${end}`;
}

export function PlannedTab() {
  const [params, setParams] = useSearchParams();
  const { week, plan } = plannedParams(params);
  const plans = useSnapshot(selectPlans);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { canWrite } = useRole();

  // The time of the slot that opened the plan dialog. A role that cannot write closes it and sends
  // nothing. Set while rendering, so the dialog does not come back with the role, as the page does
  // for its own dialogs.
  const [slot, setSlot] = useState<number | null>(null);
  if (slot !== null && !canWrite) setSlot(null);
  // A timed slot opens the dialog at its time, an all-day one on its day at the dialog's own hour.
  const openSlot = (start: Date, { allDay }: { allDay: boolean }) =>
    setSlot(
      allDay ? atDefaultHour(pickerDay(start.getTime(), timeZone), timeZone) : start.getTime()
    );
  // Where the dialog gives the focus back: the calendar's hour grid, the one stop of its slots.
  const grid = useRef<HTMLDivElement>(null);

  // A default leaves the address: null removes the parameter. The other parameters stay.
  const change = (key: 'week' | 'plan', value: string | null) =>
    setParams((current) => withChanges(current, { [key]: value }), { replace: true });

  const today = dayKey(now, timeZone);
  // The Monday of the week shown: the URL's week snapped to its Monday, or the current week.
  const thisWeek = mondayOf(today);
  const shownWeek = week === null ? thisWeek : mondayOf(week);

  // Week is the view of the URL. Month and Day open on the week shown and move a day of their own;
  // back to Week opens the week of the day they last showed.
  const [view, setView] = useState<CalendarView>('week');
  const [local, setLocal] = useState<string | null>(null);
  // The view the calendar moves to. On a click of its switch, EventCalendar 0.14 calls
  // onViewChange, then, when the new view's period differs, onDateChange with a date of its own:
  // that onDateChange is for the new view. Set in changeView, cleared by the render that follows.
  const switching = useRef<CalendarView | null>(null);
  useEffect(() => {
    switching.current = null;
  }, [view]);

  // A week goes in the URL as its Monday, the current one out of it; the week shown leaves the URL
  // as it is.
  const showWeek = (day: string) => {
    const monday = mondayOf(day);
    if (monday !== shownWeek) change('week', monday === thisWeek ? null : monday);
  };
  const changeView = (next: CalendarView) => {
    switching.current = next;
    if (next === 'week') showWeek(local ?? shownWeek);
    else if (view === 'week') setLocal(shownWeek);
    setView(next);
  };
  const changeDate = (date: Date) => {
    const d = dayKey(date.getTime(), timeZone);
    const to = switching.current ?? view;
    if (to === 'week') {
      // Back to Week the calendar picks a week of its own (the current one, from the current
      // month): the week changeView chose stays.
      if (switching.current === null) showWeek(d);
    } else if (switching.current === null && to === 'month' && sameMonth(d, today)) {
      // Moved to the month that holds today (Today, or back to it): that month stands for today,
      // so back to Week opens today's week, not the week of the 1st.
      setLocal(today);
    } else setLocal(d);
  };

  // Dates that keep their identity while they say the same: the calendar indexes its events by them.
  const shownDay = view === 'week' ? shownWeek : (local ?? shownWeek);
  const date = useMemo(() => momentOf(shownDay, timeZone), [shownDay, timeZone]);
  const currentMoment = useMemo(() => new Date(now), [now]);

  // A cancelled plan is not drawn; an ended or held one stays on its days.
  const events = useMemo<CalendarEvent[]>(
    () =>
      plans
        .filter((p) => p.state !== 'cancelled')
        .map((p) => ({
          id: p.id,
          title: eventTitle(p),
          start: new Date(p.startsAt),
          end: new Date(p.endsAt),
          allDay: false,
          intent: planIntent(p),
        })),
    [plans]
  );

  const { room } = useDrawerWidths();

  return (
    <div className="flex flex-col gap-4">
      <PlanRunnerBanner />
      <NotStarted onOpen={(id) => change('plan', id)} />
      {/* The days make room for the plan's drawer: a plan of Sunday is not under it. */}
      <div
        className={`hidden transition-[margin] duration-300 motion-reduce:transition-none md:block ${plan === null ? '' : room}`}
      >
        {/* The calendar's own title is an h3. */}
        <h2 className="sr-only">Calendar of the plans</h2>
        <EventCalendar
          events={events}
          view={view}
          onViewChange={changeView}
          date={date}
          onDateChange={changeDate}
          today={currentMoment}
          timeZone={timeZone}
          gridRef={grid}
          onEventClick={(e) => change('plan', e.id)}
          // The grid of who cannot plan offers no slot: no cursor, nothing to click.
          onSlotClick={canWrite ? openSlot : undefined}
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
      <DrawerSlot of={plan}>
        {(id) => <PlanPanel id={id} onClose={() => change('plan', null)} />}
      </DrawerSlot>
      {slot !== null && canWrite && (
        <PlanDialog at={slot} onClose={() => setSlot(null)} returnFocus={grid} />
      )}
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
              {/* Not `interactive`: the name is the one thing that opens the panel. */}
              <Card padding="sm">
                <div className="flex flex-col items-start gap-1 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge intent={PLAN_KIND_INTENTS[p.kind]}>{PLAN_KIND_LABELS[p.kind]}</Badge>
                    {p.state === 'running' && (
                      <Badge intent="info">{PLAN_STATE_LABELS.running}</Badge>
                    )}
                    {p.state === 'waiting' && (
                      <Badge intent="danger">{PLAN_STATE_LABELS.waiting}</Badge>
                    )}
                  </div>
                  <button
                    type="button"
                    className="focus-visible:focus-indicator rounded text-start font-medium"
                    onClick={() => onOpen(p.id)}
                  >
                    {breakable(planName(p))}
                  </button>
                  <p className="text-sm text-(--color-text-secondary)">
                    {windowOf(p, now, timeZone)}:{' '}
                    {/* A viewer's name is the kind and the set: the line does not say it again. */}
                    {p.reason !== null && shortSet(p) !== null && (
                      <>
                        <span className="font-mono">{breakable(fold(p.hosts))}</span>,{' '}
                      </>
                    )}
                    {nodeCount(p.hosts.length)}, {p.assignee}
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
