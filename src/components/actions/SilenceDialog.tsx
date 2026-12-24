// The silence dialog (spec §7): the action dialog's frame, with what Alertmanager asks of a
// silence, its scope, its matchers, how long it lasts and a comment; then the silence it made.
import { Button, DatePicker, Input, Modal, RadioGroup, TimePicker } from '@sckyzo/cosmos-react';
import { TriangleAlert } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { focusIfLost } from '../../app/focus';
import { useRole } from '../../app/role';
import {
  formatPickerDay,
  formatWhen,
  pickedDay,
  pickerClock,
  pickerDay,
  timeOf,
  useTimeZone,
} from '../../app/time';
import { useConfig } from '../../config';
import type { Alert, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { inMaintenance } from '../../data/production';
import { SILENCE_UNTIL_MAINTENANCE_MS, hostMatcher } from '../../data/silences';
import { useSnapshot, useSource } from '../../data/source';
import { HOUR, validateReason } from '../../data/validate';
import { SILENCE_ASK } from '../actionAsks';
import { ScrollRegion } from '../ScrollRegion';
import { useFormWrite } from '../useStoreWrite';
import { DialogContext, ImpactList, NodeTags, Refusal, TypedCount } from './ActionDialog';
import { ALERTMANAGER, nodesText, shortId } from './actionText';
import { needsTypedCount } from './guards';
import { impactOf } from './impact';
import type { MenuItem } from './menuItems';
import { useNodeAction } from './useNodeAction';

const MINUTE = 60e3;

/** The lengths For offers, in hours, then "Until the maintenance ends" and Custom. */
const HOURS = [1, 4, 12, 24, 48];
const DEFAULT_HOURS = 4;
const UNTIL = 'until';
const CUSTOM = 'custom';
/** Custom takes an end this far from now, from the first to the second. */
const CUSTOM_RANGE_MS = [5 * MINUTE, 30 * 24 * HOUR] as const;
const CUSTOM_REFUSED = 'Pick an end from 5 minutes to 30 days from now.';
const NO_TIME = 'Enter a date and a time.';
/** The scope of every alert of the nodes: no alert name. */
const EVERY = '';

const selectHosts = (s: Snapshot) => s.hosts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectSilences = (s: Snapshot) => s.silences;
const selectNow = (s: Snapshot) => s.now;

/** "Silence HostHighTemperature on 4 nodes", "Silence every alert of c145". */
const titleOf = (alertname: string | null, hosts: readonly string[]) =>
  alertname === null
    ? `Silence every alert of ${nodesText(hosts)}`
    : `Silence ${alertname} on ${nodesText(hosts)}`;

/** The end a choice of For gives from `now`: Custom's is the pickers'. */
const endOf = (choice: string, now: number) =>
  choice === UNTIL ? now + SILENCE_UNTIL_MAINTENANCE_MS : now + Number(choice) * HOUR;

/** "alertname = HostHighTemperature", "host =~ c301|c302", as Alertmanager reads them. */
function matcherLines(alertname: string | null, hosts: readonly string[]): string[] {
  const host = hostMatcher(hosts);
  return [
    ...(alertname === null ? [] : [`alertname = ${alertname}`]),
    `host ${host.isRegex ? '=~' : '='} ${host.value}`,
  ];
}

/**
 * A matcher line that a long `host =~` wraps after its pipes, between two names: a break
 * opportunity after each `|`. A name alone too long for the line still breaks (`break-words`).
 */
function MatcherLine({ line }: { line: string }) {
  const parts = line.split('|');
  const last = parts.length - 1;
  return (
    <li className="break-words">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i < last ? `${part}|` : part}
          {i < last && <wbr />}
        </Fragment>
      ))}
    </li>
  );
}

/** The alerts firing on `hosts` that the scope holds, by name: what the silence mutes now. */
function mutedNow(alerts: readonly Alert[], hosts: readonly string[], alertname: string | null) {
  const on = new Set(hosts);
  const byName = new Map<string, string[]>();
  for (const a of alerts) {
    if (a.state !== 'firing' || a.host === null || !on.has(a.host)) continue;
    if (alertname !== null && a.name !== alertname) continue;
    byName.set(a.name, [...(byName.get(a.name) ?? []), a.host]);
  }
  return [...byName].map(([name, names]) => `${name} on ${fold(names)}`);
}

/** Why "Until the maintenance ends" is disabled: the nodes that are not in maintenance. */
function notInMaintenance(out: readonly string[]): string | null {
  if (out.length === 0) return null;
  if (out.length === 1) return `${out[0]} is not in maintenance.`;
  return `${out[0]} and ${out.length - 1} more are not in maintenance.`;
}

/** A silence Alertmanager made, as its result says it. */
interface Made {
  id: string;
  hosts: string[];
  alertname: string | null;
  comment: string;
  /** Who sent it. */
  by: string;
  sentAt: number;
  endsAt: number;
  /** Sent until the maintenance ends; `linked`, the store took the link. */
  until: boolean;
  linked: boolean;
  /** "HostHighTemperature on c[301-304]", each alert name firing there when it was sent. */
  muted: string[];
}

/**
 * The silence made: its id and its end, the alerts it muted, and the journal's line. A link the
 * store refused leaves the silence to its 7-day end, which it says.
 */
function SilenceResult({ made, onClose }: { made: Made; onClose(): void }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const close = useRef<HTMLButtonElement>(null);
  const mutedId = useId();
  // Confirm went with the form: the focus goes to Close, not to the page under the dialog.
  useEffect(() => close.current?.focus(), []);
  const title = titleOf(made.alertname, made.hosts);
  const ends = formatWhen(made.endsAt, now, timeZone);
  const created = `Silence ${shortId(made.id)} created`;
  const where = made.hosts.length === 1 ? 'this node' : 'these nodes';

  return (
    <>
      <Modal.Header
        title={title}
        description={`Sent at ${formatWhen(made.sentAt, now, timeZone)} by ${made.by}`}
        onClose={onClose}
      />
      <ScrollRegion label={title}>
        <Modal.Body className="space-y-3">
          <p role="status" className="text-sm font-medium">
            {made.until && made.linked
              ? `${created}. It ends with the maintenance of ${fold(made.hosts)}, on ${ends} at the latest.`
              : `${created}, ends ${ends}.`}
          </p>
          {made.until && !made.linked && (
            <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400">
              <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span className="sr-only">Warning: </span>
              <span>
                Not linked to the maintenance: it ends then, even if the maintenance ends first.
              </span>
            </p>
          )}
          {made.muted.length > 0 ? (
            <div>
              <p id={mutedId} className="mb-1 text-sm font-medium">
                Mutes now
              </p>
              <ul aria-labelledby={mutedId} className="space-y-0.5 text-sm">
                {made.muted.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          ) : (
            // Nothing it holds was firing: the alert in scope may not be, while others are.
            <p className="text-sm">
              {made.alertname === null
                ? `No alert fired on ${where}: the silence mutes them once they do.`
                : `${made.alertname} did not fire on ${fold(made.hosts)}: the silence mutes it once it does.`}
            </p>
          )}
          <p className="rounded-lg border border-(--color-border) bg-(--color-bg-base) px-3 py-2 text-sm">
            Journal:{' '}
            <strong className="font-semibold">
              {made.alertname === null
                ? `${made.by} silenced every alert of ${fold(made.hosts)}`
                : `${made.by} silenced ${made.alertname} on ${fold(made.hosts)}`}
            </strong>
            , {`"${made.comment}"`}
          </p>
        </Modal.Body>
      </ScrollRegion>
      <Modal.Footer>
        <Button ref={close} onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </>
  );
}

/**
 * Silences alerts on the item's nodes (spec §7), in the action dialog's frame: the nodes as
 * removable tags, the scope, one alert name firing, silenced or inhibited there, the item's first,
 * or every alert, the matchers they make, what it mutes now, how long, a required comment, and the
 * count typed above 16 nodes. "Until the maintenance ends" is offered when every node is in
 * maintenance, and is then the default: Alertmanager gets a 7-day end and the store a link that
 * expires it once the maintenance ends. Confirm sends it through `useNodeAction`, under its role
 * gate, and the dialog turns into the silence made, once the store has answered for the link.
 * `NodeActionDialogs` opens it, so a role change closes it.
 */
export function SilenceDialog({
  item,
  alertname,
  context,
  prefill,
  onClose,
  returnFocus,
}: {
  item: MenuItem & { key: 'silence' };
  /** The alert of the item the dialog comes from, first in the scope; null when there is none. */
  alertname: string | null;
  /** Where the dialog comes from, after the system: "HostHighTemperature in rack r04". */
  context: string | null;
  /** The comment the field opens with. */
  prefill: string;
  onClose(): void;
  /** Where the focus goes back to when it closes; by default, what had it when it opened. */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const source = useSource();
  const send = useNodeAction();
  const createButton = useRef<HTMLButtonElement>(null);
  const { sending, storeWrite } = useFormWrite(createButton);
  const inventory = useSnapshot(selectHosts);
  const jobs = useSnapshot(selectJobs);
  const alerts = useSnapshot(selectAlerts);
  const silences = useSnapshot(selectSilences);
  const now = useSnapshot(selectNow);
  const { hostDown } = useConfig().alerts;
  const timeZone = useTimeZone();
  const commentField = useRef<HTMLInputElement>(null);
  const impactId = useId();
  const hintId = useId();
  const matchersId = useId();
  const timesId = useId();
  const refusedId = useId();

  const byName = useMemo(() => new Map(inventory.map((h) => [h.name, h])), [inventory]);
  const outOf = (hosts: readonly string[]) =>
    hosts.filter((name) => {
      const host = byName.get(name);
      return host === undefined || !inMaintenance(host);
    });

  const [hosts, setHosts] = useState(item.hosts);
  // The scope's names, fixed as the dialog opens: a choice does not move under the pointer.
  const [names] = useState(() => {
    const on = new Set(item.hosts);
    const there = [
      ...new Set(
        alerts
          .filter((a) => a.state !== 'pending' && a.host !== null && on.has(a.host))
          .map((a) => a.name)
      ),
    ].sort();
    return alertname === null ? there : [alertname, ...there.filter((n) => n !== alertname)];
  });
  const [scope, setScope] = useState(names[0] ?? EVERY);
  const [choice, setChoice] = useState(() =>
    outOf(item.hosts).length === 0 ? UNTIL : String(DEFAULT_HOURS)
  );
  const [custom, setCustom] = useState({ day: new Date(NaN), clock: '' });
  const [comment, setComment] = useState(prefill);
  const [typed, setTyped] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const { user } = useRole();

  // When the opener went away with the action, the page heading takes the focus, as ActionDialog's.
  useEffect(() => focusIfLost, []);
  // The cursor at the end of the prefill, where the user goes on typing.
  useLayoutEffect(() => {
    const field = commentField.current;
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const scopeName = scope === EVERY ? null : scope;
  const untilRefused = notInMaintenance(outOf(hosts));
  const customEnd = timeOf(custom.day, custom.clock, timeZone);
  const customError = Number.isNaN(customEnd)
    ? NO_TIME
    : customEnd - now < CUSTOM_RANGE_MS[0] || customEnd - now > CUSTOM_RANGE_MS[1]
      ? CUSTOM_REFUSED
      : null;
  const commentError = validateReason(comment, SILENCE_ASK.max, { noun: 'comment' });
  const asksCount = needsTypedCount('silence', hosts.length);
  const ready =
    commentError === null &&
    (!asksCount || typed.trim() === String(hosts.length)) &&
    (choice === UNTIL ? untilRefused === null : choice === CUSTOM ? customError === null : true);
  const title = titleOf(scopeName, hosts);
  const lines = impactOf(
    'silence',
    hosts,
    { hosts: inventory, jobs, alerts, silences },
    scopeName === null ? null : { alertname: scopeName, hostDown }
  );
  const where = hosts.length === 1 ? 'this node' : 'these nodes';

  const edited = () => setRefused(null);
  const remove = (host: string) => {
    setHosts((all) => all.filter((h) => h !== host));
    // The count typed was for the set before: it is asked again for this one.
    setTyped('');
    edited();
  };
  // Custom opens on the end the choice before gave.
  const choose = (next: string) => {
    if (next === CUSTOM && choice !== CUSTOM) {
      const end = endOf(choice, now);
      setCustom({ day: pickerDay(end, timeZone), clock: pickerClock(end, timeZone) });
    }
    setChoice(next);
    edited();
  };

  const create = async () => {
    setRefused(null);
    // The end from the world's clock as it is when it goes.
    const at = source.getSnapshot().now;
    const endsAt = choice === CUSTOM ? customEnd : endOf(choice, at);
    const text = comment.trim();
    const muted = mutedNow(alerts, hosts, scopeName);
    const sent = send('silence', hosts, text, {
      onRefused: setRefused,
      checked: hosts.length,
      silence: { alertname: scopeName, endsAt },
    });
    if (sent === null) return;
    const until = choice === UNTIL;
    // The silence stays if the store refuses the link: its 7-day end holds, as the result says.
    // The result says the link too: only a refusal toasts.
    const linked =
      until &&
      (await storeWrite(
        () => null,
        () => source.store.linkSilence(sent.id, hosts)
      ));
    setMade({
      id: sent.id,
      hosts,
      alertname: scopeName,
      comment: text,
      by: sent.by,
      sentAt: at,
      endsAt,
      until,
      linked,
      muted,
    });
  };

  const forOptions = [
    ...HOURS.map((h) => ({ value: String(h), label: `${h} h` })),
    {
      value: UNTIL,
      label: 'Until the maintenance ends',
      disabled: untilRefused !== null,
      description: untilRefused ?? undefined,
    },
    { value: CUSTOM, label: 'Custom' },
  ];

  return (
    // As the action dialog: the panel keeps to the screen, and its body scrolls between the title
    // and the buttons.
    <Modal
      open
      onClose={onClose}
      size="lg"
      className="flex max-h-[calc(100dvh-2rem)] flex-col"
      initialFocus={commentField}
      returnFocus={returnFocus}
      // The impact describes the dialog, read on open after its title.
      ariaDescribedBy={made === null ? impactId : undefined}
    >
      {made !== null ? (
        <SilenceResult made={made} onClose={onClose} />
      ) : (
        <>
          <Modal.Header
            title={title}
            description={<DialogContext systems={[ALERTMANAGER]} context={context} />}
            onClose={onClose}
          />
          <ScrollRegion label={title}>
            <Modal.Body className="space-y-4">
              <NodeTags hosts={hosts} leftOut={null} onRemove={remove} fallback={commentField} />
              <RadioGroup
                legend="Scope"
                value={scope}
                onChange={(next) => {
                  setScope(next);
                  edited();
                }}
                options={[
                  ...names.map((name) => ({ value: name, label: `Only ${name}` })),
                  { value: EVERY, label: `Every alert of ${where}` },
                ]}
              />
              <div className="space-y-2">
                <div>
                  <p id={matchersId} className="mb-1.5 text-sm font-medium">
                    Matchers
                  </p>
                  <ul
                    aria-labelledby={matchersId}
                    className="rounded-lg border border-(--color-border) px-3 py-2 font-mono text-xs"
                  >
                    {matcherLines(scopeName, hosts).map((line) => (
                      <MatcherLine key={line} line={line} />
                    ))}
                  </ul>
                </div>
                <ImpactList id={impactId} lines={lines} />
              </div>
              <div className="space-y-2">
                <RadioGroup
                  legend="For"
                  orientation="horizontal"
                  value={choice}
                  onChange={choose}
                  options={forOptions}
                />
                {choice === CUSTOM && (
                  <div>
                    <div className="grid grid-cols-2 items-end gap-2">
                      <DatePicker
                        label="End"
                        fullWidth
                        value={custom.day}
                        format={formatPickerDay}
                        fromDate={pickerDay(now, timeZone)}
                        toDate={pickerDay(now + CUSTOM_RANGE_MS[1], timeZone)}
                        // A click on the day picked clears it: the day stays.
                        onChange={(d) => {
                          if (d) setCustom((c) => ({ ...c, day: pickedDay(d) }));
                          edited();
                        }}
                      />
                      <TimePicker
                        aria-label="End time"
                        fullWidth
                        hourCycle="h23"
                        value={custom.clock}
                        aria-invalid={customError !== null || undefined}
                        aria-describedby={customError === null ? undefined : timesId}
                        onChange={(clock) => {
                          setCustom((c) => ({ ...c, clock }));
                          edited();
                        }}
                      />
                    </div>
                    <p
                      id={timesId}
                      aria-live="polite"
                      className="mt-1 text-xs text-red-700 empty:hidden dark:text-red-400"
                    >
                      {customError}
                    </p>
                  </div>
                )}
              </div>
              <div>
                <Input
                  ref={commentField}
                  label="Comment"
                  required
                  autoComplete="off"
                  labelTrailing={
                    <span className="font-mono text-xs text-(--color-text-secondary)">
                      {[...comment.trim()].length}/{SILENCE_ASK.max}
                    </span>
                  }
                  value={comment}
                  // An empty field is not an error yet: Confirm is disabled, and the label says it
                  // is required.
                  error={comment.trim() === '' ? undefined : (commentError ?? undefined)}
                  aria-describedby={hintId}
                  onChange={(e) => {
                    setComment(e.target.value);
                    edited();
                  }}
                />
                <p id={hintId} className="mt-1 text-xs text-(--color-text-secondary)">
                  Alertmanager keeps it, signed {user}.
                </p>
              </div>
              {asksCount && (
                <TypedCount
                  count={hosts.length}
                  value={typed}
                  onChange={(value) => {
                    setTyped(value);
                    edited();
                  }}
                />
              )}
            </Modal.Body>
          </ScrollRegion>
          <Modal.Footer className="flex-wrap">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              ref={createButton}
              // Until the link is answered too: a second click would make a second silence.
              disabled={!ready || sending}
              aria-describedby={refused === null ? undefined : refusedId}
              onClick={create}
            >
              {SILENCE_ASK.confirm}
            </Button>
            {refused !== null && <Refusal id={refusedId} text={refused} />}
          </Modal.Footer>
        </>
      )}
    </Modal>
  );
}
