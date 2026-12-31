// Plan a maintenance: its kind, its nodes, a reason, its start and end in the Times zone,
// when the drain starts, and who intervenes. The dialog runs the store's own checks before it
// sends, so a plan the store would refuse sends nothing: the times (`planWindowError`), the reason
// (`planReasonMax`, a guide: the store checks it with the plan's own id), who intervenes, and what
// keeps a plan from its nodes (`planConflict`). Its pure parts are in `planForm.ts`.
import { Button, DatePicker, Input, Modal, Select, TimePicker } from '@sckyzo/cosmos-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { focusIfLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatPickerDay, formatWhen, pickedDay, useTimeZone } from '../../app/time';
import { useFormWrite } from '../../components/useStoreWrite';
import { jobsOnHosts, knownJobs } from '../../data/jobsOnHosts';
import type { Snapshot } from '../../data/model';
import { countedNames } from '../../data/nodeset';
import { isSlurmKnown } from '../../data/packs';
import { drainFrom, planConflict, type PlanInput, type PlanKind } from '../../data/plans';
import { useSnapshot, useSource } from '../../data/source';
import {
  DRAIN_LEADS_H,
  HOUR,
  PLAN_TOO_LONG,
  assigneeError,
  parseNodeset,
  planReasonMax,
  planWindowError,
  validateReason,
} from '../../data/validate';
import { PLAN_KIND_LABELS } from './planned';
import { conflictError, nodesLine, openingWhen, pickerDay, timeOf, whenOf } from './planForm';

const selectHosts = (s: Snapshot) => s.hosts;
const selectPlans = (s: Snapshot) => s.board.plans;
const selectNow = (s: Snapshot) => s.now;

/** The drain's default lead, in hours, so running jobs can end. */
const DEFAULT_LEAD_H = 4;

const KINDS = (Object.keys(PLAN_KIND_LABELS) as PlanKind[]).map((kind) => ({
  value: kind,
  label: PLAN_KIND_LABELS[kind],
}));

/** What each kind does, step by step. */
const KIND_STEPS: Record<PlanKind, string> = {
  maintenance: 'Drain, then maintenance, then back to production once the checks pass.',
  drain: 'Drain, then resume at the end.',
  update: 'As a maintenance, named an update.',
};

const LEADS = DRAIN_LEADS_H.map((h) => ({
  value: String(h),
  label: h === 0 ? 'At the start' : `${h} h before the start`,
}));

/**
 * The dialog that plans a maintenance, opened at `at` (a slot of the calendar), or with nothing
 * (the header's button) tomorrow at 08:00. It closes once the store has the plan; until then the
 * button is disabled and the fields hold, as what is changed then would be lost: the text fields are
 * read only, the pickers and selects disabled. A plan the store refuses leaves it open.
 * `returnFocus` is where the focus goes back as it closes.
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
  const planButton = useRef<HTMLButtonElement>(null);
  const { sending, storeWrite } = useFormWrite(planButton);
  const { user } = useRole();
  const hosts = useSnapshot(selectHosts);
  const slurmKnown = useSnapshot(isSlurmKnown);
  const jobs = useSnapshot(knownJobs);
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
  const [assignee, setAssignee] = useState(user);

  const byName = useMemo(() => new Map(hosts.map((h) => [h.name, h])), [hosts]);
  const parsed = useMemo(
    () =>
      parseNodeset(nodes, (name) => (byName.has(name) ? null : `Not in the inventory: ${name}`)),
    [nodes, byName]
  );
  const set = 'hosts' in parsed ? parsed.hosts : null;
  const isSlurm = (name: string) => (byName.get(name)?.slurm ?? null) !== null;
  const slurm = slurmKnown ? (set?.filter(isSlurm).length ?? 0) : null;
  const onSet = useMemo(
    () => (set === null || jobs === null ? null : jobsOnHosts(jobs.running, set)),
    [jobs, set]
  );

  const startsAt = timeOf(when.startDay, when.startClock, timeZone);
  const endsAt = timeOf(when.endDay, when.endClock, timeZone);
  const drainAt = startsAt - lead * HOUR;
  const timesError =
    Number.isNaN(startsAt) || Number.isNaN(endsAt)
      ? 'Enter a start time and an end time.'
      : planWindowError({ drainAt, startsAt, endsAt }, now);

  let nodesError: string | null = null;
  if (nodes.trim() !== '' && 'error' in parsed) nodesError = parsed.error;
  else if (set !== null && timesError === null) {
    // The store's own rule, in its own order: after the times, a Drain only plan with no Slurm
    // node, then a node another plan holds.
    const asked = { kind, hosts: set, drainAt, endsAt };
    // Until Slurm has answered, only the store can say that none is a Slurm node.
    const conflict = planConflict(plans, asked, slurmKnown ? isSlurm : () => true, now);
    if (conflict !== null) nodesError = conflictError(conflict, plans, now, timeZone);
  }
  const reasonMax = planReasonMax(user);
  const reasonError = validateReason(reason, reasonMax, { noLeadingDash: true });
  const whoError = assigneeError(assignee);
  const drainsAt = drainFrom(drainAt, now);
  const drainSays =
    lead === 0 || timesError !== null
      ? undefined
      : drainsAt === now
        ? 'Drains the Slurm nodes at once: that time is past.'
        : `Drains the Slurm nodes from ${formatWhen(drainsAt, now, timeZone)}.`;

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

  // A new start keeps the plan's length: the end moves with it. A start emptied to type another one
  // has no length: the one it had before counts.
  const lastStart = useRef(startsAt);
  const moveStart = (day: Date, clock: string) => {
    if (!Number.isNaN(startsAt)) lastStart.current = startsAt;
    const from = lastStart.current;
    setWhen((w) => {
      const start = timeOf(day, clock, timeZone);
      const length = timeOf(w.endDay, w.endClock, timeZone) - from;
      if (Number.isNaN(start) || Number.isNaN(length)) {
        return { ...w, startDay: day, startClock: clock };
      }
      return whenOf(start, start + length, timeZone);
    });
  };

  // Enter in a time field settles what was typed (Cosmos), and a new start moves the end with it: the
  // form must not send the plan on that same key, with an end nobody has seen.
  const keepEnter = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (input === null) return;
    const done = `Planned: ${countedNames(input.hosts)}`;
    if (await storeWrite(done, () => store.plan(input, user))) onClose();
  };

  const today = pickerDay(now, timeZone);
  // The times' error is said once, under the four fields, and named by the two time fields, which
  // take aria-invalid and aria-describedby. A plan too long is said by the End date's own
  // error instead, where it is fixed, so the line stays for the two time fields, for assistive
  // technology only.
  const timesDescribed = timesError === null ? undefined : timesId;
  const tooLong = timesError === PLAN_TOO_LONG;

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
            disabled={sending}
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
            readOnly={sending}
            description={
              set === null
                ? undefined
                : nodesLine(set.length, slurm, onSet?.jobs.length ?? null, onSet?.users ?? [])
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
            readOnly={sending}
            autoComplete="off"
            // An empty field is not an error yet: the button is disabled, and the label says what
            // is expected.
            error={reason.trim() === '' ? undefined : (reasonError ?? undefined)}
            onChange={(e) => setReason(e.target.value)}
          />
          <div>
            {/* Lined up at the top: the End date's error goes under it, not under its time. */}
            <div className="grid grid-cols-2 items-start gap-x-2 gap-y-4" onKeyDown={keepEnter}>
              <DatePicker
                label="Start"
                fullWidth
                value={when.startDay}
                format={formatPickerDay}
                weekStartsOn={1}
                fromDate={today}
                disabled={sending}
                // A click on the day picked clears it: the day stays.
                onChange={(d) => d && moveStart(pickedDay(d), when.startClock)}
              />
              <TimePicker
                aria-label="Start time"
                labelSpace
                fullWidth
                hourCycle="h23"
                disabled={sending}
                value={when.startClock}
                aria-invalid={timesError !== null || undefined}
                aria-describedby={timesDescribed}
                onChange={(clock) => moveStart(when.startDay, clock)}
              />
              <DatePicker
                label="End"
                fullWidth
                value={when.endDay}
                format={formatPickerDay}
                weekStartsOn={1}
                fromDate={today}
                disabled={sending}
                error={tooLong ? PLAN_TOO_LONG : undefined}
                onChange={(d) => d && setWhen((w) => ({ ...w, endDay: pickedDay(d) }))}
              />
              <TimePicker
                aria-label="End time"
                labelSpace
                fullWidth
                hourCycle="h23"
                disabled={sending}
                value={when.endClock}
                aria-invalid={timesError !== null || undefined}
                aria-describedby={timesDescribed}
                onChange={(clock) => setWhen((w) => ({ ...w, endClock: clock }))}
              />
            </div>
            <p
              id={timesId}
              aria-live="polite"
              className={
                tooLong ? 'sr-only' : 'mt-1 text-xs text-red-700 empty:hidden dark:text-red-400'
              }
            >
              {timesError}
            </p>
          </div>
          <Select
            label="Drain from"
            options={LEADS}
            value={String(lead)}
            description={drainSays}
            disabled={sending}
            onChange={(e) => setLead(Number(e.target.value))}
          />
          <Input
            label="Who intervenes"
            value={assignee}
            readOnly={sending}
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
          <Button ref={planButton} type="submit" disabled={input === null || sending}>
            Plan maintenance
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
