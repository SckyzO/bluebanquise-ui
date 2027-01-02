// The plan panel: a plan's fields, its nodes and their state, its journal, and Cancel… until it
// starts or End now… while it runs, each with a reason, and Start now… on one that was missed. A
// viewer gets the states and the names only: no reason, no journal, and the buttons disabled, or none
// on a plan that waits for a person.
import {
  AlertBanner,
  Button,
  DescriptionList,
  EmptyState,
  Link,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusIsLost, pageHeading } from '../../app/focus';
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
import { useStoreQueue, type StoreQueue } from '../../components/useStoreWrite';
import { formatDuration } from '../../data/age';
import type { Host, JournalQuery, Plan } from '../../data/model';
import { namesText } from '../../data/nodeset';
import { isSlurmKnown } from '../../data/packs';
import { selectHosts, selectNow, selectPlans, useSnapshot, useSource } from '../../data/source';
import { HOUR, STORE_TEXT_MAX } from '../../data/validate';
import { AppDrawer, DrawerSection } from '../../components/AppDrawer';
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

// A plan writes a handful of entries: one read has them all.
const JOURNAL_LIMIT = 100;
const DAY = 24 * HOUR;

/** A drain lead as the plan dialog offers it, in hours: "4 h", "24 h"; a shorter one "2 h 30". */
const leadOf = (ms: number) => (ms < DAY ? formatDuration(ms) : `${Math.round(ms / HOUR)} h`);

/** What the panel asks a reason for: Cancel… until the plan starts, End now… until its end has run. */
type Offer = 'cancel' | 'end';

const OFFERS: Record<
  Offer,
  {
    label: string;
    icon: LucideIcon;
    title: (name: string) => string;
    text: (plan: Plan, now: number) => string;
    confirm: string;
    /** The dialog's dismiss button, when "Cancel" would say the opposite. */
    dismiss?: string;
  }
> = {
  cancel: {
    label: 'Cancel…',
    icon: ACTION_ICONS.cancelPlan,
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
    icon: ACTION_ICONS.maintStop,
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
  // Start now… and Cancel… are both there: the second click waits for the answer to the first. Held
  // here, so that a write still says that it went through once the drawer shows another plan.
  const queue = useStoreQueue();
  if (plan === undefined) {
    return (
      <AppDrawer title={`Plan ${id}`} subject={id} onClose={onClose}>
        <EmptyState
          title="This plan is not on the board."
          description="The board keeps a plan 7 days after it ends or is cancelled."
        />
      </AppDrawer>
    );
  }
  // Another plan is another drawer: the journal read, and the question asked, were of the one before.
  return <PlanDrawer key={id} plan={plan} queue={queue} onClose={onClose} />;
}

function PlanDrawer({ plan, queue, onClose }: { plan: Plan; queue: StoreQueue; onClose(): void }) {
  const { user, canRead, canWrite } = useRole();
  const { store } = useSource();
  const hosts = useSnapshot(selectHosts);
  const slurmKnown = useSnapshot(isSlurmKnown);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  // The question on screen: a new object each time one is asked, so that an answer closes its own.
  const [question, setQuestion] = useState<{ offer: Offer } | null>(null);
  const asked = question?.offer ?? null;
  const [starting, setStarting] = useState(false);
  // The footer's Cancel… or End now…, and the drawer's title.
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Where a reason dialog gives the focus back, read as it closes: the button that opened it while
  // it is on the page (Esc, Keep the plan, Cancel), else the title.
  const back = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const button = opener.current;
        if (button !== null && button.isConnected && !button.disabled) return button;
        return heading.current;
      },
      set current(_) {},
    }),
    []
  );
  // A write takes the opener away in the commit that closes the dialog, and the dialog can give it
  // the focus just before it goes; focusIfLost then sends it behind the drawer, to the heading of the
  // page. Once a dialog has closed, the title takes it from there, and leaves it to what the person
  // went to in the page.
  // Start now closes its question before the store answers: its button goes later, with the state.
  const wasAsked = useRef(false);
  useEffect(() => {
    if (asked !== null || starting) {
      wasAsked.current = true;
      return;
    }
    if (!wasAsked.current) return;
    if (focusIsLost() || document.activeElement === pageHeading()) heading.current?.focus();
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
      <AppDrawer
        title={name}
        description={`${PLAN_KIND_LABELS[plan.kind]}, ${nodeCount(plan.hosts.length)}`}
        subject={plan.id}
        headingRef={heading}
        onClose={onClose}
        actions={
          offer !== null &&
          (canWrite || !isWaiting) && (
            <>
              <OperatorButton
                ref={opener}
                variant="secondary"
                icon={OFFERS[offer].icon}
                onClick={() => setQuestion({ offer })}
              >
                {OFFERS[offer].label}
              </OperatorButton>
              {isWaiting && (
                <Button icon={ACTION_ICONS.maintStart} onClick={() => setStarting(true)}>
                  Start now…
                </Button>
              )}
            </>
          )
        }
      >
        {isWaiting && (
          <AlertBanner intent="warning" title="This plan did not start">
            {missedText} {drainedText(plan)} Without a start, BBUI cancels it at its end.
          </AlertBanner>
        )}
        <DescriptionList compact>
          <DescriptionList.Item label="Kind">{PLAN_KIND_LABELS[plan.kind]}</DescriptionList.Item>
          <DescriptionList.Item label="Nodes">
            {set === null ? (
              <CountedSet hosts={plan.hosts} />
            ) : (
              <>
                <Link href={`/hosts?${new URLSearchParams({ nodes: set })}`} className="font-mono">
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
          <DescriptionList.Item label="State">{PLAN_STATE_LABELS[plan.state]}</DescriptionList.Item>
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
      </AppDrawer>
      {starting && isWaiting && canWrite && (
        <StartNowDialog plan={plan} onClose={() => setStarting(false)} onConfirm={start} />
      )}
      {asked !== null && canWrite && (
        <ReasonDialog
          title={OFFERS[asked].title(name)}
          text={OFFERS[asked].text(plan, now)}
          max={STORE_TEXT_MAX}
          confirmLabel={OFFERS[asked].confirm}
          confirmIcon={OFFERS[asked].icon}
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
    <DrawerSection title="Nodes">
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
    </DrawerSection>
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
    <DrawerSection title="Journal">
      <JournalTable
        compact
        aria-label="Journal"
        rows={page?.entries ?? []}
        loading={loading}
        error={error}
        emptyTitle="Nothing in the journal for this plan."
      />
    </DrawerSection>
  );
}
