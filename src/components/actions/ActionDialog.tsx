import { AlertBanner, Badge, Button, Input, Modal, Tag } from '@sckyzo/cosmos-react';
import { TriangleAlert } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { focusIfLost } from '../../app/focus';
import type { Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';
import { validateReason } from '../../data/validate';
import { ScrollRegion } from '../ScrollRegion';
import {
  actionTitle,
  confirmLabel,
  leftOutText,
  reasonHint,
  reasonRuleOf,
  systemsOf,
  type ActionItem,
} from './actionText';
import { TYPED_COUNT_ABOVE, batchText, batchesOf, needsTypedCount } from './guards';
import { impactOf, type ImpactLine } from './impact';
import type { MenuItem } from './menuItems';
import { ResultView, type DialogSent } from './ResultView';
import { useBatches, type SentAction } from './useBatches';
import { useNodeAction } from './useNodeAction';

/** Where the form starts: the item's nodes, or a retry's failed ones with the reason sent. */
interface FormStart {
  hosts: string[];
  leftOut: MenuItem['leftOut'];
  reason: string;
  /** A retry asks the count again: the focus goes to its field. */
  retry: boolean;
  /** A new form for each start: what was typed in the last one does not carry. */
  n: number;
}

const selectHosts = (s: Snapshot) => s.hosts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectSilences = (s: Snapshot) => s.silences;

const COUNT_HINT = `Asked above ${TYPED_COUNT_ABOVE} nodes, for every action.`;

// The frame of the action dialog and of the silence dialog: the system and where the dialog comes
// from, the nodes, the impact, the typed count, and the refusal under Confirm.

/** Under the title: a badge per system the action goes to, then where the dialog comes from. */
export function DialogContext({
  systems,
  context,
}: {
  systems: readonly string[];
  context: string | null;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {systems.map((system) => (
        <Badge key={system} size="sm">
          {system}
        </Badge>
      ))}
      {context !== null && <span>{context}</span>}
    </span>
  );
}

/**
 * The nodes of an action: a removable tag per node, the last one not, or past 16 the folded set
 * and "Show the N"; then the nodes left out. As a tag goes, the focus moves to the tag now at its
 * place, or to `fallback` once the last one cannot be removed; once the set opens, to its first
 * tag.
 */
export function NodeTags({
  hosts,
  leftOut,
  onRemove,
  fallback,
}: {
  hosts: readonly string[];
  /** "Left out: c301, c302 (already on)", or null. */
  leftOut: string | null;
  onRemove(host: string): void;
  fallback: RefObject<HTMLElement | null>;
}) {
  const [expanded, setExpanded] = useState(false);
  // The remove button of each tag, to move the focus once one goes.
  const tags = useRef(new Map<string, HTMLElement>());
  // The place of the tag that went, or 0 once the folded set opens: the next render focuses there.
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    const at = focusAt.current;
    if (at === null) return;
    focusAt.current = null;
    // The tag now at that place, or the fallback once the last one cannot be removed.
    const tag = hosts.length > 1 ? tags.current.get(hosts[Math.min(at, hosts.length - 1)]!) : null;
    (tag ?? fallback.current)?.focus();
  });
  const folded = hosts.length > TYPED_COUNT_ABOVE && !expanded;

  return (
    <div className="space-y-2">
      {folded ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-mono">{fold([...hosts])}</span>
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setExpanded(true);
              focusAt.current = 0;
            }}
          >
            Show the {hosts.length}
          </Button>
        </p>
      ) : (
        <ul aria-label="Nodes" className="flex flex-wrap gap-1.5">
          {hosts.map((host, i) => (
            <li key={host}>
              <Tag
                size="sm"
                className="font-mono"
                ref={(el) => {
                  if (el === null) tags.current.delete(host);
                  else tags.current.set(host, el);
                }}
                onRemove={
                  hosts.length > 1
                    ? () => {
                        focusAt.current = i;
                        onRemove(host);
                      }
                    : undefined
                }
              >
                {host}
              </Tag>
            </li>
          ))}
        </ul>
      )}
      {leftOut !== null && <p className="text-sm text-(--color-text-secondary)">{leftOut}</p>}
    </div>
  );
}

/** The color of a warning line of the impact list. */
export const WARNING_LINE_TONE = 'text-amber-700 dark:text-amber-400';

/** What the action does, one line each: the first leads, a warning carries its mark. */
export function ImpactList({ id, lines }: { id: string; lines: readonly ImpactLine[] }) {
  return (
    <ul
      id={id}
      aria-label="Impact"
      className="space-y-1 rounded-lg border border-(--color-border) bg-(--color-bg-base) px-3 py-2 text-sm"
    >
      {lines.map((line, i) => (
        <li
          key={line.text}
          // The first line is the main consequence: it leads, as the mockup sets it in bold.
          className={
            [
              i === 0 && 'font-medium',
              line.warning && `flex items-start gap-1.5 ${WARNING_LINE_TONE}`,
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
        >
          {line.warning && (
            <>
              <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span className="sr-only">Warning: </span>
            </>
          )}
          {line.text}
        </li>
      ))}
    </ul>
  );
}

/**
 * "Type 96 to confirm", above 16 nodes: Confirm stays disabled until the field holds the count.
 * Empty is not wrong yet; a count that is not the set's is.
 */
export function TypedCount({
  count,
  value,
  onChange,
  ref,
}: {
  count: number;
  value: string;
  onChange(value: string): void;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <Input
      ref={ref}
      // "Type 96 to confirm", the count in bold, as the mockup has it: Cosmos's `label` is a
      // string, so the count and the rest of the sentence follow it in `labelTrailing`, inside the
      // label. The label's space keeps the words apart in the field's name.
      label="Type "
      labelTrailing={
        <span>
          <strong>{count}</strong> to confirm
        </span>
      }
      placeholder={String(count)}
      description={COUNT_HINT}
      inputMode="numeric"
      autoComplete="off"
      aria-invalid={value.trim() !== '' && value.trim() !== String(count) ? true : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Why the last send was refused, under Confirm, which `id` describes. */
export function Refusal({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} role="alert" className="basis-full text-end text-sm text-red-700 dark:text-red-400">
      {text}
    </p>
  );
}

/**
 * The nodes, the reason, the impact and the typed count of an action, until it is sent. The
 * count is checked against the nodes the form holds now: a tag removed clears it. Enter sends
 * nothing: an action on many nodes goes from Confirm only. Changing the reason or the nodes clears
 * the refusal of the last send.
 */
function ActionForm({
  item,
  context,
  start,
  refused,
  reasonField,
  impactId,
  onSend,
  onEdit,
  onClose,
}: {
  item: ActionItem;
  context: string | null;
  start: FormStart;
  refused: string | null;
  reasonField: RefObject<HTMLInputElement | null>;
  /** The id of the impact list, which describes the dialog. */
  impactId: string;
  onSend(hosts: string[], checked: number, reason: string): void;
  /** The reason or the nodes changed. */
  onEdit(): void;
  onClose(): void;
}) {
  const { key } = item;
  const [hosts, setHosts] = useState(start.hosts);
  const [reason, setReason] = useState(start.reason);
  const [typed, setTyped] = useState('');
  const inventory = useSnapshot(selectHosts);
  const jobs = useSnapshot(selectJobs);
  const alerts = useSnapshot(selectAlerts);
  const silences = useSnapshot(selectSilences);
  const countField = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const refusedId = useId();
  // The batch notice is said once with the dialog, not announced: the layout effect drops the
  // `alert` role Cosmos gives every AlertBanner, as the node map style editor does. It holds while
  // the role stays a constant prop (docs/cosmos-ports.md).
  const notice = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    notice.current?.querySelectorAll('[role="alert"]').forEach((el) => el.removeAttribute('role'));
  });

  // The cursor at the end of the prefill, where the user goes on typing.
  useLayoutEffect(() => {
    const field = reasonField.current;
    field?.setSelectionRange(field.value.length, field.value.length);
  }, [reasonField]);
  // A retry comes back to the form from its result, whose button had the focus: the count it asks
  // again takes it, else the reason.
  useEffect(() => {
    if (start.retry) (countField.current ?? reasonField.current)?.focus();
  }, [start.retry, reasonField]);

  const order = useMemo(() => new Map(inventory.map((h, i) => [h.name, i])), [inventory]);
  const rule = reasonRuleOf(key);
  const error = validateReason(reason, rule.max, { noLeadingDash: rule.noLeadingDash });
  const asksCount = needsTypedCount(key, hosts.length);
  const countOk = typed.trim() === String(hosts.length);
  const ready = error === null && (!asksCount || countOk);
  const batches = batchesOf(key, hosts, order).length;
  const lines = impactOf(key, hosts, { hosts: inventory, jobs, alerts, silences });

  const remove = (host: string) => {
    setHosts((now) => now.filter((h) => h !== host));
    // The count typed was for the set before: it is asked again for this one.
    setTyped('');
    onEdit();
  };

  return (
    <>
      <Modal.Header
        title={actionTitle(key, hosts)}
        description={<DialogContext systems={systemsOf(key)} context={context} />}
        onClose={onClose}
      />
      {/* The scroller between the title and the buttons: a tab stop while it scrolls, so the
          keyboard reaches what no field or button in it can bring into view. */}
      <ScrollRegion label={actionTitle(key, hosts)}>
        <Modal.Body className="space-y-4">
          <NodeTags
            hosts={hosts}
            leftOut={leftOutText(start.leftOut)}
            onRemove={remove}
            fallback={reasonField}
          />
          {batches > 1 && (
            <div ref={notice}>
              <AlertBanner intent={rule.danger ? 'danger' : 'warning'}>
                {batchText(batches)}
              </AlertBanner>
            </div>
          )}
          <div>
            <Input
              ref={reasonField}
              label="Reason"
              required
              autoComplete="off"
              labelTrailing={
                <span className="font-mono text-xs text-(--color-text-secondary)">
                  {[...reason.trim()].length}/{rule.max}
                </span>
              }
              value={reason}
              // An empty field is not an error yet: Confirm is disabled, and the label says it is
              // required.
              error={reason.trim() === '' ? undefined : (error ?? undefined)}
              // Cosmos shows the error in place of its description: the hint is a line of its own,
              // so where the reason goes stays said while it is refused.
              aria-describedby={hintId}
              onChange={(e) => {
                setReason(e.target.value);
                onEdit();
              }}
            />
            <p id={hintId} className="mt-1 text-xs text-(--color-text-secondary)">
              {reasonHint(key)}
            </p>
          </div>
          {lines.length > 0 && <ImpactList id={impactId} lines={lines} />}
          {asksCount && (
            <TypedCount
              ref={countField}
              count={hosts.length}
              value={typed}
              onChange={(value) => {
                setTyped(value);
                onEdit();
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
          intent={rule.danger ? 'danger' : undefined}
          disabled={!ready}
          aria-describedby={refused === null ? undefined : refusedId}
          onClick={() => onSend(hosts, hosts.length + start.leftOut.length, reason.trim())}
        >
          {confirmLabel(key, hosts)}
        </Button>
        {refused !== null && <Refusal id={refusedId} text={refused} />}
      </Modal.Footer>
    </>
  );
}

/**
 * The one dialog of an action on one node or many (spec §7): the nodes, removable but the last,
 * folded past 16, and the ones left out; a required reason, prefilled; the impact; the batches of
 * a power change; the count typed above 16 nodes. Confirm sends it through `useNodeAction`, and
 * the dialog turns into its result. A refusal at send shows the message under Confirm: nothing is
 * sent or written. `onConfirm`, when given, takes the reason in place of sending: the host page's
 * Take out of production is its own run. Elsewhere a take-out is sent here, and the Shell's runner
 * starts its maintenance once the drain ends, the dialog open or not.
 */
export function ActionDialog({
  item,
  context,
  prefill,
  onClose,
  returnFocus,
  onConfirm,
  onSent,
  resultNote,
}: {
  item: ActionItem;
  /** Where the dialog comes from, after the system: "HostHighTemperature in rack r10". */
  context: string | null;
  /** The reason the field opens with. */
  prefill: string;
  onClose(): void;
  /** Where the focus goes back to when it closes; by default, what had it when it opened. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** Takes the reason, trimmed, in place of sending. */
  onConfirm?(reason: string): void;
  /** Hears of each action the dialog sent: Confirm's, and each Retry's. */
  onSent?(sent: SentAction): void;
  /** A line the result shows under the journal's. */
  resultNote?: ReactNode;
}) {
  const send = useNodeAction();
  const { get } = useBatches();
  const { key } = item;
  const reasonField = useRef<HTMLInputElement>(null);
  const impactId = useId();
  const [start, setStart] = useState<FormStart>({
    hosts: item.hosts,
    leftOut: item.leftOut,
    reason: prefill,
    retry: false,
    n: 0,
  });
  const [refused, setRefused] = useState<string | null>(null);
  const [sent, setSent] = useState<DialogSent | null>(null);
  // When the opener went away with the action, the page heading takes the focus, as ReasonDialog's.
  useEffect(() => focusIfLost, []);

  const sendNow = (hosts: string[], checked: number, reason: string) => {
    if (onConfirm !== undefined) return onConfirm(reason);
    setRefused(null);
    const action = send(key, hosts, reason, { onRefused: setRefused, checked });
    if (action === null) return;
    setSent({ ...action, key });
    onSent?.(action);
  };

  // A new action on the failed nodes, with the same reason. Above 16 nodes the form asks the count
  // again; otherwise it goes at once, and a refusal brings the form back with the message.
  const retry = (failed: string[]) => {
    const reason = sent!.reason;
    const back = () => {
      setStart((now) => ({ hosts: failed, leftOut: [], reason, retry: true, n: now.n + 1 }));
      setSent(null);
    };
    setRefused(null);
    if (needsTypedCount(key, failed.length)) return back();
    const refusal: { message?: string } = {};
    const action = send(key, failed, reason, {
      onRefused: (message) => {
        refusal.message = message;
      },
      checked: failed.length,
    });
    if (action !== null) {
      setSent({ ...action, key });
      return onSent?.(action);
    }
    back();
    setRefused(refusal.message ?? null);
  };

  return (
    // The Cosmos panel never scrolls, and 96 tags or 96 rows would push Confirm off the screen: the
    // panel keeps to the screen, less the overlay's 1 rem around it, and a ScrollRegion around its
    // body scrolls between the title and the buttons.
    <Modal
      open
      onClose={onClose}
      size="lg"
      className="flex max-h-[calc(100dvh-2rem)] flex-col"
      initialFocus={reasonField}
      returnFocus={returnFocus}
      // The form's impact describes the dialog, read on open after its title; the result keeps its header's
      // description, who sent it and when.
      // Cosmos hands `ariaDescribedBy` on to its dialog, but `ModalProps` does not declare it
      // (docs/cosmos-ports.md): the spread passes it.
      {...{ ariaDescribedBy: sent === null ? impactId : undefined }}
    >
      {sent === null ? (
        <ActionForm
          key={start.n}
          item={item}
          context={context}
          start={start}
          refused={refused}
          reasonField={reasonField}
          impactId={impactId}
          onSend={sendNow}
          onEdit={() => setRefused(null)}
          onClose={onClose}
        />
      ) : (
        // A batched action changes as its batches go: the Shell holds it as it is now. A retry sent
        // at once is a new result, which takes the focus its Retry had.
        <ResultView
          key={sent.id}
          sent={{ ...(get(sent.id) ?? sent), key }}
          onRetry={retry}
          onClose={onClose}
          resultNote={resultNote}
        />
      )}
    </Modal>
  );
}
