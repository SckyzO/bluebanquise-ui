// The plan panel: a plan's fields, its nodes and their state, its journal, and Cancel… until it
// starts or End now… while it runs, each with a reason, and Start now… on one that was missed. A
// viewer gets the states and the names only: no reason, no journal, and the buttons disabled, or none
// on a plan that waits for a person.
import {
  AlertBanner,
  Button,
  DescriptionList,
  Drawer,
  EmptyState,
  Link,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useRole } from '../../app/role';
import { formatFull, formatWhen, useTimeZone } from '../../app/time';
import { badgeLabel } from '../../components/badgeLabel';
import { breakable } from '../../components/breakable';
import { shownSlurmState } from '../../components/mapLayers';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { OperatorButton } from '../../components/OperatorButton';
import { ReasonDialog } from '../../components/ReasonDialog';
import { AppTable } from '../../components/table/AppTable';
import { CountedSet, HostName, Nothing } from '../../components/table/cells';
import { useStoreQueue } from '../../components/useStoreWrite';
import { formatDuration } from '../../data/age';
import type { Host, JournalQuery, Plan, Snapshot } from '../../data/model';
import { namesText } from '../../data/nodeset';
import { isSlurmKnown } from '../../data/packs';
import { useSnapshot, useSource } from '../../data/source';
import { HOUR, STORE_TEXT_MAX } from '../../data/validate';
import { JournalTable } from './JournalTab';
import {
  drainedText,
  dueAt,
  HELD_LABELS,
  heldGroups,
  nodeCount,
  PLAN_KIND_LABELS,
  PLAN_STATE_LABELS,
  planName,
  shortSet,
} from './planned';
import { StartNowDialog } from './StartNowDialog';
import { useJournal } from './useJournal';

const selectPlans = (s: Snapshot) => s.board.plans;
const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

// A plan writes a handful of entries: one read has them all.
const JOURNAL_LIMIT = 100;
const DAY = 24 * HOUR;
// The drawer's Close button, named here so the panel can find it to give it the focus.
const CLOSE_LABEL = 'Close drawer';

/** A drain lead as the plan dialog offers it, in hours: "4 h", "24 h"; a shorter one "2 h 30". */
const leadOf = (ms: number) => (ms < DAY ? formatDuration(ms) : `${Math.round(ms / HOUR)} h`);

/** What the panel asks a reason for: Cancel… until the plan starts, End now… until its end has run. */
type Offer = 'cancel' | 'end';

const OFFERS: Record<
  Offer,
  {
    label: string;
    title: (name: string) => string;
    text: (plan: Plan, now: number) => string;
    confirm: string;
    /** The dialog's dismiss button, when "Cancel" would say the opposite. */
    dismiss?: string;
  }
> = {
  cancel: {
    label: 'Cancel…',
    title: (name) => `Cancel "${name}"`,
    text: (plan, now) => {
      if (plan.drained !== null && plan.drained.length > 0)
        return 'Its steps do not run, and the nodes it drained go back to production.';
      // The board has the nodes of a drain once it is over.
      return plan.state === 'scheduled' && plan.drained === null && plan.drainAt <= now
        ? 'Its steps do not run, and any node it has drained goes back to production.'
        : 'Its steps do not run.';
    },
    confirm: 'Cancel the plan',
    // One Cancel in the dialog: the one that cancels the plan.
    dismiss: 'Keep the plan',
  },
  end: {
    label: 'End now…',
    title: (name) => `End "${name}" now`,
    text: (plan) =>
      plan.kind === 'drain'
        ? 'The nodes it drained go back to production now.'
        : 'BBUI probes the nodes now. Those whose checks pass leave maintenance and go back to production; the others stay in maintenance.',
    confirm: 'End now',
  },
};

/** The panel of plan `id`, or what the board says when it does not hold it. */
export function PlanPanel({ id, onClose }: { id: string; onClose(): void }) {
  const plans = useSnapshot(selectPlans);
  const plan = plans.find((p) => p.id === id);
  if (plan === undefined) {
    return (
      <Drawer open onClose={onClose} size="lg">
        <Drawer.Header title={`Plan ${id}`} onClose={onClose} />
        <Drawer.Body>
          <EmptyState
            title="This plan is not on the board."
            description="The board keeps a plan 7 days after it ends or is cancelled."
          />
        </Drawer.Body>
      </Drawer>
    );
  }
  return <PlanDrawer plan={plan} onClose={onClose} />;
}

function PlanDrawer({ plan, onClose }: { plan: Plan; onClose(): void }) {
  const { user, canRead, canWrite } = useRole();
  const { store } = useSource();
  // Start now… and Cancel… are both there: the second click waits for the answer to the first.
  const queue = useStoreQueue();
  const hosts = useSnapshot(selectHosts);
  const slurmKnown = useSnapshot(isSlurmKnown);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  // The question on screen: a new object each time one is asked, so that an answer closes its own.
  const [question, setQuestion] = useState<{ offer: Offer } | null>(null);
  const asked = question?.offer ?? null;
  const [starting, setStarting] = useState(false);
  // The footer's Cancel… or End now…, and the drawer's body, to find its Close button.
  const opener = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const closeButton = () =>
    body.current
      ?.closest('[role="dialog"]')
      ?.querySelector<HTMLElement>(`button[aria-label="${CLOSE_LABEL}"]`) ?? null;
  // Where a reason dialog gives the focus back, read as it closes: the button that opened it while
  // it is on the page (Esc, Keep the plan, Cancel), else Close.
  const back = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const button = opener.current;
        if (button !== null && button.isConnected && !button.disabled) return button;
        return closeButton();
      },
      set current(_) {},
    }),
    []
  );
  // A write takes the opener away in the commit that closes the dialog, and the dialog can give it
  // the focus just before it goes; focusIfLost then sends it behind the drawer. Once a dialog has
  // closed, a focus that is not in the drawer goes to Close; from anywhere inside, Tab and Shift+Tab
  // stay in the drawer.
  // Start now closes its question before the store answers: its button goes later, with the state.
  const wasAsked = useRef(false);
  useEffect(() => {
    if (asked !== null || starting) {
      wasAsked.current = true;
      return;
    }
    if (!wasAsked.current) return;
    const dialog = body.current?.closest('[role="dialog"]');
    if (dialog?.contains(document.activeElement) !== true) closeButton()?.focus();
  }, [asked, starting, plan.state]);

  const isWaiting = plan.state === 'waiting';
  // End now… goes once the end has run: End now sets the end to now, and so does the end's timer.
  const offer: Offer | null =
    plan.state === 'scheduled' || isWaiting
      ? 'cancel'
      : plan.state === 'running' && plan.endsAt > now
        ? 'end'
        : null;
  // A role that cannot write closes the question and sends nothing, and so does a plan that no
  // longer offers it (it started while Cancel… was open, or ended while End now… was). Set while
  // rendering, so it does not come back with the role, as the page does for its note dialog.
  if (asked !== null && (!canWrite || asked !== offer)) setQuestion(null);
  if (starting && (!canWrite || !isWaiting)) setStarting(false);
  const name = planName(plan);
  const set = shortSet(plan);
  // For a notice, which has no room for thousands of names.
  const said = namesText(plan.hosts);
  // They hold reasons: a viewer asks nothing.
  const journal = useJournal(canRead ? journalOf(plan.id) : null);
  // The newest first. It says when the step was due and what kept BBUI from it.
  const missed = journal.page?.entries.find((e) => e.action === 'not started')?.text ?? '';
  const missedText = /^Not started: d/.test(missed)
    ? `D${missed.slice('Not started: d'.length)}.`
    : `It was due at ${formatWhen(dueAt(plan), now, timeZone)}.`;

  const start = () => {
    setStarting(false);
    const done = `Starting now: ${said}`;
    void queue(`start ${plan.id}`, done, () => store.startPlan(plan.id, user));
  };
  const send = async (reason: string) => {
    const done = await (asked === 'cancel'
      ? queue(`cancel ${plan.id}`, `Cancelled: ${said}`, () =>
          store.cancelPlan(plan.id, reason, user)
        )
      : queue(`end ${plan.id}`, `Ending now: ${said}`, () => store.endPlan(plan.id, reason, user)));
    if (done) setQuestion((now) => (now === question ? null : now));
  };

  return (
    <>
      <Drawer open onClose={onClose} size="lg" labels={{ close: CLOSE_LABEL }}>
        <Drawer.Header title={name} onClose={onClose} />
        <Drawer.Body>
          <div ref={body} className="flex flex-col gap-6">
            {isWaiting && (
              <AlertBanner intent="warning" title="This plan did not start">
                {missedText} {drainedText(plan)} Without a start, BBUI cancels it at its end.
              </AlertBanner>
            )}
            <DescriptionList compact>
              <DescriptionList.Item label="Kind">
                {PLAN_KIND_LABELS[plan.kind]}
              </DescriptionList.Item>
              <DescriptionList.Item label="Nodes">
                {set === null ? (
                  <CountedSet hosts={plan.hosts} />
                ) : (
                  <>
                    <Link
                      href={`/hosts?${new URLSearchParams({ nodes: set })}`}
                      className="font-mono"
                    >
                      {/* In one box: the link is a flex row. */}
                      <span className="wrap-anywhere">{breakable(set)}</span>
                    </Link>
                    , {nodeCount(plan.hosts.length)}
                  </>
                )}
              </DescriptionList.Item>
              {plan.reason !== null && (
                <DescriptionList.Item label="Reason">{plan.reason}</DescriptionList.Item>
              )}
              <DescriptionList.Item label="Start">
                {formatFull(plan.startsAt, timeZone)}
              </DescriptionList.Item>
              <DescriptionList.Item label="End">
                {formatFull(plan.endsAt, timeZone)}
              </DescriptionList.Item>
              <DescriptionList.Item label="Drain from">
                {plan.drainAt === plan.startsAt
                  ? 'At the start'
                  : `${leadOf(plan.startsAt - plan.drainAt)} before the start (${formatWhen(plan.drainAt, now, timeZone)})`}
              </DescriptionList.Item>
              <DescriptionList.Item label="Who intervenes">{plan.assignee}</DescriptionList.Item>
              <DescriptionList.Item label="Created">
                {formatFull(plan.at, timeZone)} by {plan.by}
              </DescriptionList.Item>
              <DescriptionList.Item label="State">
                {PLAN_STATE_LABELS[plan.state]}
              </DescriptionList.Item>
              {heldGroups(plan, hosts, slurmKnown).map(({ why, hosts: held }) => {
                const names = shortSet({ hosts: held });
                return (
                  <DescriptionList.Item key={why} label={HELD_LABELS[why]} mono={names !== null}>
                    {names ?? <CountedSet hosts={held} />}
                  </DescriptionList.Item>
                );
              })}
            </DescriptionList>
            <PlanNodes plan={plan} canOpen={canRead} />
            {canRead && <PlanJournal journal={journal} />}
          </div>
        </Drawer.Body>
        {offer !== null && (canWrite || !isWaiting) && (
          <Drawer.Footer>
            <OperatorButton ref={opener} variant="secondary" onClick={() => setQuestion({ offer })}>
              {OFFERS[offer].label}
            </OperatorButton>
            {isWaiting && <Button onClick={() => setStarting(true)}>Start now…</Button>}
          </Drawer.Footer>
        )}
      </Drawer>
      {starting && isWaiting && canWrite && (
        <StartNowDialog plan={plan} onClose={() => setStarting(false)} onConfirm={start} />
      )}
      {asked !== null && canWrite && (
        <ReasonDialog
          title={OFFERS[asked].title(name)}
          text={OFFERS[asked].text(plan, now)}
          max={STORE_TEXT_MAX}
          confirmLabel={OFFERS[asked].confirm}
          cancelLabel={OFFERS[asked].dismiss}
          intent={asked === 'cancel' ? 'danger' : undefined}
          returnFocus={back}
          onConfirm={send}
          onClose={() => setQuestion(null)}
        />
      )}
    </>
  );
}

/** The plan's nodes and their state now. An operator opens a node's page from its row. */
function PlanNodes({ plan, canOpen }: { plan: Plan; canOpen: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const slurmKnown = useSnapshot(isSlurmKnown);
  const rows = useMemo(() => {
    const byName = new Map(hosts.map((h) => [h.name, h]));
    return plan.hosts.flatMap((name) => byName.get(name) ?? []);
  }, [hosts, plan.hosts]);
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'name',
        label: 'Node',
        render: (h) => <HostName name={h.name} opens={canOpen} />,
      },
      {
        key: 'state',
        label: 'State',
        render: (h) => <NodeStateBadge layer="fed" state={h.fed} />,
      },
      {
        key: 'slurm',
        label: 'Slurm',
        render: (h) => {
          const state = shownSlurmState(h, slurmKnown);
          return state === 'none' ? (
            <Nothing word="not a Slurm node" />
          ) : (
            <NodeStateBadge layer="slurm" state={state} />
          );
        },
      },
    ],
    [canOpen, slurmKnown]
  );
  const phone = useCallback(
    (h: Host) => {
      const slurm = shownSlurmState(h, slurmKnown);
      return {
        first: (
          <>
            <HostName name={h.name} opens={canOpen} />
            <NodeStateBadge layer="fed" state={h.fed} />
          </>
        ),
        second: slurm === 'none' ? null : `Slurm: ${badgeLabel('slurm', slurm)}`,
      };
    },
    [canOpen, slurmKnown]
  );
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Nodes</h3>
      {/* 10 a page, so the journal under it is in reach. */}
      <AppTable
        place="card"
        aria-label="Nodes"
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={(h) => h.name}
        rowHref={canOpen ? (h) => `/hosts/${h.name}` : undefined}
      />
    </section>
  );
}

const journalOf = (id: string): JournalQuery => ({
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: id,
  since: 0,
  offset: 0,
  limit: JOURNAL_LIMIT,
});

/** The plan's entries, as the Journal shows them. Operators only: they hold reasons. */
function PlanJournal({
  journal: { page, loading, error },
}: {
  journal: ReturnType<typeof useJournal>;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Journal</h3>
      <JournalTable
        compact
        aria-label="Journal"
        rows={page?.entries ?? []}
        loading={loading}
        error={error}
        emptyTitle="Nothing in the journal for this plan."
      />
    </section>
  );
}
