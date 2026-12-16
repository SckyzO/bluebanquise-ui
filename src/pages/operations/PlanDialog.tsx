// Plan a maintenance (spec §9): its kind, its nodes, a reason, its start and end in the Times zone,
// when the drain starts, and who intervenes. The dialog runs the store's own checks before it
// sends, so a plan the store would refuse sends nothing: the times (`planWindowError`), the reason
// (`planReasonMax`, a guide: the store checks it with the plan's own id), who intervenes, a Drain
// only plan with no Slurm node, and a node another plan holds then (`planOverlap`).
import { Button, DatePicker, Input, Modal, Select, TimePicker } from '@sckyzo/cosmos-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { focusIfLost } from '../../app/focus';
import { USER } from '../../app/role';
import { formatWhen, useTimeZone, zoneSuffix } from '../../app/time';
import { useStoreWrite } from '../../components/useStoreWrite';
import { jobsOnHosts } from '../../data/jobsOn';
import type { Plan, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { planOverlap, type PlanInput, type PlanKind } from '../../data/plans';
import { useSnapshot, useSource } from '../../data/source';
import {
  DRAIN_LEADS_H,
  assigneeError,
  parseNodeset,
  planReasonMax,
  planWindowError,
  validateReason,
} from '../../data/validate';
import { fromCalendarDate, toCalendarDate } from './calendar';
import { PLAN_KIND_LABELS, nodeCount, planName } from './planned';

const selectHosts = (s: Snapshot) => s.hosts;
const selectRunning = (s: Snapshot) => s.jobs.running;
const selectPlans = (s: Snapshot) => s.board.plans;
const selectNow = (s: Snapshot) => s.now;

const HOUR = 3_600_000;

/** The hour a plan starts at when nothing else says: tomorrow's, or the day's of an all-day slot. */
export const PLAN_DEFAULT_HOUR = 8;
/** How long a new plan lasts until the user says otherwise. */
const DEFAULT_LENGTH = 4 * HOUR;
/** The drain's default lead, in hours, so running jobs can end (spec §9). */
const DEFAULT_LEAD_H = 4;
/** The people the nodes line names before it counts the rest. */
const USERS_NAMED = 3;

const KINDS = (Object.keys(PLAN_KIND_LABELS) as PlanKind[]).map((kind) => ({
  value: kind,
  label: PLAN_KIND_LABELS[kind],
}));

/** What each kind does, from spec §9. */
const KIND_STEPS: Record<PlanKind, string> = {
  maintenance: 'Drain, then maintenance, then back to production once the checks pass.',
  drain: 'Drain, then resume at the end.',
  update: 'As a maintenance, named an update.',
};

const LEADS = DRAIN_LEADS_H.map((h) => ({
  value: String(h),
  label: h === 0 ? 'At the start' : `${h} h before the start`,
}));

// The pickers draw in the browser's zone: they get dates of the calendar, whose fields there show
// the wall clock of the Times zone (`toCalendarDate`), and give them back the same way.
const two = (n: number) => String(n).padStart(2, '0');
/** The time a date of the calendar shows, as TimePicker takes it: "08:00". */
const clockOf = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
/** The day of a date of the calendar, at its midnight, as DatePicker takes it. */
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** A day as the app writes it: "12 Dec 2026". */
const formatDay = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The time `day` at `clock` ("08:00") stands for in `timeZone`, or NaN with no time. */
function timeOf(day: Date, clock: string, timeZone: string | undefined): number {
  const match = /^(\d{2}):(\d{2})$/.exec(clock);
  if (match === null) return NaN;
  const [, hours, minutes] = match.map(Number);
  return fromCalendarDate(
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes),
    timeZone
  );
}

/** When the plan runs, as the pickers hold it. */
interface When {
  startDay: Date;
  startClock: string;
  endDay: Date;
  endClock: string;
}

function whenOf(start: number, end: number, timeZone: string | undefined): When {
  const from = toCalendarDate(start, timeZone);
  const to = toCalendarDate(end, timeZone);
  return {
    startDay: dayOf(from),
    startClock: clockOf(from),
    endDay: dayOf(to),
    endClock: clockOf(to),
  };
}

/**
 * Where the dialog opens: at `at`, else tomorrow at the default hour, in the Times zone; the plan
 * lasts the default length.
 */
function openingWhen(at: number | null, now: number, timeZone: string | undefined): When {
  let start = at;
  if (start === null) {
    const today = toCalendarDate(now, timeZone);
    const tomorrow = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1,
      PLAN_DEFAULT_HOUR
    );
    start = fromCalendarDate(tomorrow, timeZone);
  }
  return whenOf(start, start + DEFAULT_LENGTH, timeZone);
}

/**
 * The window a plan holds, in the zone: "Sat 08:00 to 12:00 UTC", or "Fri 20:00 to Sat 04:00 UTC"
 * across midnight. A day from today to the next 6 is named by its weekday alone; any other also
 * by its date, "Thu 24 Dec 08:00", as a weekday would name two days.
 */
function spanOf(from: number, to: number, now: number, timeZone: string | undefined): string {
  const today = dayOf(toCalendarDate(now, timeZone));
  const weekOut = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const moment = (d: Date) => {
    const near = d >= today && d < weekOut;
    const day = d.toLocaleDateString(
      'en-GB',
      near ? { weekday: 'short' } : { weekday: 'short', day: 'numeric', month: 'short' }
    );
    return `${day} ${clockOf(d)}`;
  };
  const start = toCalendarDate(from, timeZone);
  const end = toCalendarDate(to, timeZone);
  const sameDay = dayOf(start).getTime() === dayOf(end).getTime();
  return `${moment(start)} to ${sameDay ? clockOf(end) : moment(end)}${zoneSuffix(timeZone)}`;
}

/** The refusal of an overlap: the node, the plan that holds it, and when, from its drain. */
function overlapError(
  plans: Plan[],
  hosts: string[],
  window: { drainAt: number; endsAt: number },
  now: number,
  timeZone: string | undefined
): string | null {
  const overlap = planOverlap(plans, hosts, window);
  const holder = overlap && plans.find((p) => p.id === overlap.plan);
  if (!overlap || !holder) return null;
  const span = spanOf(holder.drainAt, holder.endsAt, now, timeZone);
  return `${overlap.host} is in "${planName(holder)}" on ${span}.`;
}

/** "4 nodes, 4 Slurm nodes, 3 running jobs (alice, bob, carol and 2 more)". */
function nodesLine(nodes: number, slurm: number, jobs: number, users: string[]): string {
  const parts = [nodeCount(nodes)];
  parts.push(slurm === 0 ? 'no Slurm node' : slurm === 1 ? '1 Slurm node' : `${slurm} Slurm nodes`);
  if (slurm > 0 && jobs === 0) parts.push('no running job');
  if (jobs > 0) {
    const rest = users.length - USERS_NAMED;
    const named = users.slice(0, USERS_NAMED).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
    parts.push(`${jobs === 1 ? '1 running job' : `${jobs} running jobs`} (${named})`);
  }
  return parts.join(', ');
}

/**
 * The dialog that plans a maintenance, opened at `at` (a slot of the calendar), or with nothing
 * (the header's button) tomorrow at 08:00. It closes once the store has the plan. `returnFocus`
 * is where the focus goes back as it closes.
 */
export function PlanDialog({
  at,
  onClose,
  returnFocus,
}: {
  at: number | null;
  onClose(): void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const hosts = useSnapshot(selectHosts);
  const running = useSnapshot(selectRunning);
  const plans = useSnapshot(selectPlans);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const first = useRef<HTMLInputElement>(null);
  const timesId = useId();
  // When the opener goes away with the write, the page heading takes the focus, as NoteDialog does.
  useEffect(() => focusIfLost, []);

  const [kind, setKind] = useState<PlanKind>('maintenance');
  const [nodes, setNodes] = useState('');
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState(() => openingWhen(at, now, timeZone));
  const [lead, setLead] = useState(DEFAULT_LEAD_H);
  const [assignee, setAssignee] = useState(USER);

  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const parsed = useMemo(
    () =>
      parseNodeset(nodes, (name) => (byName.has(name) ? null : `Not in the inventory: ${name}`)),
    [nodes, byName]
  );
  const set = 'hosts' in parsed ? parsed.hosts : null;
  const slurm = set?.filter((name) => (byName.get(name)?.slurm ?? null) !== null).length ?? 0;
  const onSet = useMemo(() => (set === null ? null : jobsOnHosts(running, set)), [running, set]);

  const startsAt = timeOf(when.startDay, when.startClock, timeZone);
  const endsAt = timeOf(when.endDay, when.endClock, timeZone);
  const drainAt = startsAt - lead * HOUR;
  const timesError =
    Number.isNaN(startsAt) || Number.isNaN(endsAt)
      ? 'Enter a start time and an end time.'
      : planWindowError({ drainAt, startsAt, endsAt }, now);

  let nodesError: string | null = null;
  if (nodes.trim() !== '' && 'error' in parsed) nodesError = parsed.error;
  else if (set !== null && kind === 'drain' && slurm === 0) {
    nodesError = 'None of them is a Slurm node.';
  } else if (set !== null && timesError === null) {
    // The store drains a past drain time at once: it holds the nodes from now.
    nodesError = overlapError(
      plans,
      set,
      { drainAt: Math.max(drainAt, now), endsAt },
      now,
      timeZone
    );
  }
  const reasonMax = planReasonMax(USER);
  const reasonError = validateReason(reason, reasonMax, { noLeadingDash: true });
  const whoError = assigneeError(assignee);
  const drainSays =
    lead === 0 || timesError !== null
      ? undefined
      : drainAt <= now
        ? 'Drains the Slurm nodes at once: that time is past.'
        : `Drains the Slurm nodes from ${formatWhen(drainAt, now, timeZone)}.`;

  const input: PlanInput | null =
    set !== null &&
    nodesError === null &&
    reasonError === null &&
    whoError === null &&
    timesError === null
      ? {
          kind,
          hosts: set,
          reason: reason.trim(),
          drainAt,
          startsAt,
          endsAt,
          assignee: assignee.trim(),
        }
      : null;

  // A new start keeps the plan's length: the end moves with it.
  const moveStart = (day: Date, clock: string) =>
    setWhen((w) => {
      const start = timeOf(day, clock, timeZone);
      const length =
        timeOf(w.endDay, w.endClock, timeZone) - timeOf(w.startDay, w.startClock, timeZone);
      if (Number.isNaN(start) || Number.isNaN(length)) {
        return { ...w, startDay: day, startClock: clock };
      }
      return whenOf(start, start + length, timeZone);
    });

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (input === null) return;
    if (storeWrite(`Planned: ${fold(input.hosts)}`, () => store.plan(input, USER))) onClose();
  };

  const today = dayOf(toCalendarDate(now, timeZone));
  // A time that is not valid names the two time fields, the only ones that can say it.
  const timesDescribed = timesError === null ? undefined : timesId;

  return (
    <Modal open onClose={onClose} size="md" initialFocus={first} returnFocus={returnFocus}>
      <Modal.Header title="Plan a maintenance" onClose={onClose} />
      <form onSubmit={send} noValidate>
        <Modal.Body className="space-y-4">
          <Select
            label="Kind"
            options={KINDS}
            value={kind}
            description={KIND_STEPS[kind]}
            onChange={(e) => setKind(e.target.value as PlanKind)}
          />
          <Input
            label="Nodes"
            className="font-mono"
            placeholder="c[001-004]"
            value={nodes}
            autoComplete="off"
            spellCheck={false}
            ref={first}
            description={
              set === null || onSet === null
                ? undefined
                : nodesLine(set.length, slurm, onSet.jobs.length, onSet.users)
            }
            error={nodesError ?? undefined}
            onChange={(e) => setNodes(e.target.value)}
          />
          <Input
            label="Reason"
            labelTrailing={
              <span className="font-mono text-xs text-(--color-text-secondary)">
                {[...reason.trim()].length}/{reasonMax}
              </span>
            }
            value={reason}
            autoComplete="off"
            // An empty field is not an error yet: the button is disabled, and the label says what
            // is expected.
            error={reason.trim() === '' ? undefined : (reasonError ?? undefined)}
            onChange={(e) => setReason(e.target.value)}
          />
          <div>
            <div className="grid grid-cols-2 items-end gap-x-2 gap-y-4">
              <DatePicker
                label="Start"
                fullWidth
                value={when.startDay}
                format={formatDay}
                fromDate={today}
                // A click on the day picked clears it: the day stays.
                onChange={(d) => d && moveStart(dayOf(d), when.startClock)}
              />
              <TimePicker
                aria-label="Start time"
                fullWidth
                value={when.startClock}
                aria-invalid={timesError !== null || undefined}
                aria-describedby={timesDescribed}
                onChange={(clock) => moveStart(when.startDay, clock)}
              />
              <DatePicker
                label="End"
                fullWidth
                value={when.endDay}
                format={formatDay}
                fromDate={today}
                onChange={(d) => d && setWhen((w) => ({ ...w, endDay: dayOf(d) }))}
              />
              <TimePicker
                aria-label="End time"
                fullWidth
                value={when.endClock}
                aria-invalid={timesError !== null || undefined}
                aria-describedby={timesDescribed}
                onChange={(clock) => setWhen((w) => ({ ...w, endClock: clock }))}
              />
            </div>
            <p
              id={timesId}
              aria-live="polite"
              className="mt-1 text-xs text-red-700 empty:hidden dark:text-red-400"
            >
              {timesError}
            </p>
          </div>
          <Select
            label="Drain from"
            options={LEADS}
            value={String(lead)}
            description={drainSays}
            onChange={(e) => setLead(Number(e.target.value))}
          />
          <Input
            label="Who intervenes"
            value={assignee}
            autoComplete="off"
            spellCheck={false}
            error={whoError ?? undefined}
            onChange={(e) => setAssignee(e.target.value)}
          />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={input === null}>
            Plan maintenance
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
