import { AlertBanner, Badge, Button, Modal, Tag } from '@sckyzo/cosmos-react';
import { TriangleAlert } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import { focusIfLost } from '../../app/focus';
import { allows, useRole } from '../../app/role';
import { useHasTool } from '../../app/site';
import { fold } from '../../data/nodeset';
import type { ActionJob } from '../../data/model';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { validateReason } from '../../data/validate';
import { LineField } from '../LineField';
import { TypedCount } from '../TypedCount';
import { breakable } from '../breakable';
import {
  actionTitle,
  confirmLabel,
  leftOutText,
  nameOf,
  reasonHint,
  reasonRuleOf,
  systemsOf,
  type ActionItem,
} from './actionText';
import {
  TYPED_COUNT_ABOVE,
  batchesOf,
  callName,
  isPowerChange,
  needOf,
  needsTypedCount,
  powerWarning,
  racksOf,
  roleRefusal,
} from './guards';
import { impactOf, type ImpactLine } from './impact';
import type { MenuItem } from './menuItems';
import { ResultView } from './ResultView';
import type { Sent } from './sentResult';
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
          <span className="font-mono wrap-anywhere">{breakable(fold([...hosts]))}</span>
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
      {leftOut !== null && (
        <p className="text-sm wrap-anywhere text-(--color-text-secondary)">{breakable(leftOut)}</p>
      )}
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
          // The first line is the main consequence: it leads, in bold.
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
          <span className="min-w-0 wrap-anywhere">{breakable(line.text)}</span>
        </li>
      ))}
    </ul>
  );
}

/** "Type 96 to confirm", above 16 nodes: Confirm stays disabled until the field holds the count. */
export function ConfirmCount(props: Omit<ComponentProps<typeof TypedCount>, 'label' | 'hint'>) {
  return (
    <TypedCount
      {...props}
      label={
        <>
          Type <strong>{props.count}</strong> to confirm
        </>
      }
      hint={COUNT_HINT}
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
  warningId,
  onSend,
  onEdit,
  onClose,
}: {
  item: Pick<ActionItem, 'key'>;
  context: string | null;
  start: FormStart;
  refused: string | null;
  reasonField: RefObject<HTMLTextAreaElement | null>;
  /** The id of the impact list, which describes the dialog. */
  impactId: string;
  /** The id of the warning of a large power change, which describes it too. */
  warningId: string;
  onSend(hosts: string[], checked: number, reason: string): void;
  /** The reason or the nodes changed. */
  onEdit(): void;
  onClose(): void;
}) {
  const { key } = item;
  const [hosts, setHosts] = useState(start.hosts);
  const [reason, setReason] = useState(start.reason);
  const [typed, setTyped] = useState('');
  const snapshot = useSnapshot(selectSnapshot);
  const hasSlurmrestd = useHasTool('slurmrestd');
  const { hosts: inventory } = snapshot;
  const countField = useRef<HTMLInputElement>(null);
  const refusedId = useId();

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

  const warning = useMemo(
    // The other actions have none: their dialog does not go through the inventory at each tick.
    () =>
      isPowerChange(key) ? powerWarning(key, batchesOf(key, hosts, racksOf(inventory))) : null,
    [key, hosts, inventory]
  );
  const { user } = useRole();
  const rule = reasonRuleOf(key, user);
  const error = validateReason(reason, rule.max, { noLeadingDash: rule.noLeadingDash });
  const asksCount = needsTypedCount(key, hosts.length);
  const countOk = typed.trim() === String(hosts.length);
  const ready = error === null && (!asksCount || countOk);
  const lines = impactOf(key, hosts, { ...snapshot, hasSlurmrestd });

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
      <Modal.Body className="space-y-4">
        <NodeTags
          hosts={hosts}
          leftOut={leftOutText(start.leftOut)}
          onRemove={remove}
          fallback={reasonField}
        />
        {warning !== null && (
          // Read with the dialog, and not again when a removed node changes the count.
          <AlertBanner intent={rule.danger ? 'danger' : 'warning'} role="none">
            <div id={warningId} className="space-y-1">
              {warning.map((sentence) => (
                <p key={sentence}>{sentence}</p>
              ))}
            </div>
          </AlertBanner>
        )}
        <div>
          <LineField
            ref={reasonField}
            label="Reason"
            required
            autoComplete="off"
            max={rule.max}
            value={reason}
            // An empty field is not an error yet: Confirm is disabled, and the label says it is
            // required.
            error={reason.trim() === '' ? undefined : (error ?? undefined)}
            description={reasonHint(key, user)}
            onChange={(value) => {
              setReason(value);
              onEdit();
            }}
          />
        </div>
        {lines.length > 0 && <ImpactList id={impactId} lines={lines} />}
        {asksCount && (
          <ConfirmCount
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
 * The one dialog of an action on one node or many: the nodes, removable but the last,
 * folded past 16, and the ones left out; a required reason, prefilled; the impact; the warning of a
 * large power change; the count typed above 16 nodes. Confirm sends it through `useNodeAction`, and
 * the dialog turns into its result. A refusal at send shows the message under Confirm: nothing is
 * sent or written. `onConfirm`, when given, takes the reason in place of sending: the host page's
 * Take out of production is its own run. Elsewhere a take-out is sent here, and the Shell's runner
 * starts its maintenance once the drain ends, the dialog open or not.
 *
 * With `result`, it opens on what an action did, as the bell does: a Retry there asks first, with the
 * nodes and the reason filled in. Somebody else may have sent it, and hours ago.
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
  result,
}: {
  item: Pick<ActionItem, 'key' | 'hosts' | 'leftOut'>;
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
  /** A line the result shows under the reason. */
  resultNote?: ReactNode;
  /** An action sent before it opens, and its jobs as last seen. */
  result?: { sent: SentAction & Sent; seen: readonly ActionJob[] };
}) {
  const send = useNodeAction();
  const { get } = useBatches();
  const role = useRole();
  const { key } = item;
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const impactId = useId();
  const warningId = useId();
  const [start, setStart] = useState<FormStart>({
    hosts: item.hosts,
    leftOut: item.leftOut,
    reason: prefill,
    retry: false,
    n: 0,
  });
  const [refused, setRefused] = useState<string | null>(null);
  const [sent, setSent] = useState<SentAction | null>(result?.sent ?? null);
  // When the opener went away with the action, the page heading takes the focus, as ReasonDialog's.
  useEffect(() => focusIfLost, []);

  const sendNow = (hosts: string[], checked: number, reason: string) => {
    if (onConfirm !== undefined) return onConfirm(reason);
    setRefused(null);
    const action = send(key, hosts, reason, { onRefused: setRefused, checked, hasResult: true });
    if (action === null) return;
    setSent(action);
    onSent?.(action);
  };

  // A new action on these nodes, with the same reason. Above 16 nodes the form asks the count again;
  // otherwise it goes at once, and a refusal brings the form back with the message.
  const retry = (failed: string[]) => {
    const reason = sent!.reason;
    const back = () => {
      setStart((now) => ({ hosts: failed, leftOut: [], reason, retry: true, n: now.n + 1 }));
      setSent(null);
    };
    setRefused(null);
    if (sent!.id === result?.sent.id || needsTypedCount(key, failed.length)) return back();
    const refusal: { message?: string } = {};
    const action = send(key, failed, reason, {
      onRefused: (message) => {
        refusal.message = message;
      },
      checked: failed.length,
      hasResult: true,
    });
    if (action !== null) {
      setSent(action);
      return onSent?.(action);
    }
    back();
    setRefused(refusal.message ?? null);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size={sent === null ? 'lg' : 'xl'}
      initialFocus={reasonField}
      returnFocus={returnFocus}
      // The form's warning and impact describe the dialog, read on open after its title; the result
      // keeps its header's description, who sent it and when.
      ariaDescribedBy={sent === null ? `${warningId} ${impactId}` : undefined}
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
          warningId={warningId}
          onSend={sendNow}
          onEdit={() => setRefused(null)}
          onClose={onClose}
        />
      ) : (
        // A batched action changes as its batches go: the Shell holds it as it is now. A retry sent
        // at once is a new result, which takes the focus its Retry had.
        <ResultView
          key={sent.id}
          // An action of another page grows as it sends.
          sent={get(sent.id) ?? (sent.id === result?.sent.id ? result.sent : sent)}
          name={nameOf(key)}
          systems={systemsOf(key)}
          call={callName(key)}
          seen={sent.id === result?.sent.id ? result.seen : undefined}
          again={(hosts) =>
            allows(role, needOf(key)) && roleRefusal(role.role, key, hosts.length) === null
              ? () => retry(hosts)
              : null
          }
          onClose={onClose}
          resultNote={resultNote}
        />
      )}
    </Modal>
  );
}
