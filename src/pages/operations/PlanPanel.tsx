// The plan panel (spec §9): a plan's fields, its nodes and their state, its journal, and Cancel…
// while it is scheduled or End now… while it runs, each with a reason. A viewer gets the states and
// the names only (spec §12): no reason, no journal, and the buttons disabled.
import {
  Button,
  DataTable,
  DescriptionList,
  Drawer,
  EmptyState,
  Link,
  Tooltip,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { useMemo, useRef, useState } from 'react';
import { USER, useRole } from '../../app/role';
import { formatFull, formatWhen, useTimeZone } from '../../app/time';
import { slurmCellState } from '../../components/mapLayers';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { ReasonDialog } from '../../components/ReasonDialog';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { Host, JournalQuery, Plan, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { STORE_TEXT_MAX } from '../../data/validate';
import { JournalTable } from './JournalTab';
import { PLAN_KIND_LABELS, PLAN_STATE_LABELS, nodeCount, planName } from './planned';
import { formatDuration } from './age';
import { useJournal } from './useJournal';

const selectPlans = (s: Snapshot) => s.board.plans;
const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

// A plan writes a handful of entries: one page holds them all.
const JOURNAL_LIMIT = 100;
// The nodes a page: the journal comes under them.
const NODES_PAGE = 10;

/** What the panel offers: Cancel… while the plan is scheduled, End now… until its end has run. */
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
    // Its drain runs on time: past its drain time, the plan drained its nodes.
    text: (plan, now) =>
      plan.drainAt <= now
        ? 'Its steps do not run, and the nodes it drained go back to production.'
        : 'Its steps do not run.',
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
  const { canAct } = useRole();
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const [asked, setAsked] = useState<Offer | null>(null);
  // Where the focus goes back as a reason dialog closes: the write takes its opener away.
  const heading = useRef<HTMLSpanElement>(null);

  // End now… goes once the end has run: End now sets the end to now, and so does the end's timer.
  const offer: Offer | null =
    plan.state === 'scheduled'
      ? 'cancel'
      : plan.state === 'running' && plan.endsAt > now
        ? 'end'
        : null;
  // A role that cannot write closes the question and sends nothing, and so does a plan that no
  // longer offers it (it started while Cancel… was open, or ended while End now… was). Set while
  // rendering, so it does not come back with the role, as the page does for its note dialog.
  if (asked !== null && (!canAct || asked !== offer)) setAsked(null);
  const name = planName(plan);
  const set = fold(plan.hosts);

  const send = (reason: string) => {
    const done =
      asked === 'cancel'
        ? storeWrite(`Cancelled: ${set}`, () => store.cancelPlan(plan.id, reason, USER))
        : storeWrite(`Ending now: ${set}`, () => store.endPlan(plan.id, reason, USER));
    if (done) setAsked(null);
  };

  return (
    <>
      <Drawer open onClose={onClose} size="lg">
        <Drawer.Header
          title={
            <span ref={heading} tabIndex={-1}>
              {name}
            </span>
          }
          onClose={onClose}
        />
        <Drawer.Body>
          <div className="flex flex-col gap-6">
            <DescriptionList compact>
              <DescriptionList.Item label="Kind">
                {PLAN_KIND_LABELS[plan.kind]}
              </DescriptionList.Item>
              <DescriptionList.Item label="Nodes">
                <Link href={`/hosts?${new URLSearchParams({ nodes: set })}`} className="font-mono">
                  {set}
                </Link>
                , {nodeCount(plan.hosts.length)}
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
                  : `${formatDuration(plan.startsAt - plan.drainAt)} before the start (${formatWhen(plan.drainAt, now, timeZone)})`}
              </DescriptionList.Item>
              <DescriptionList.Item label="Who intervenes">{plan.assignee}</DescriptionList.Item>
              <DescriptionList.Item label="Created">
                {formatFull(plan.at, timeZone)} by {plan.by}
              </DescriptionList.Item>
              <DescriptionList.Item label="State">
                {PLAN_STATE_LABELS[plan.state]}
              </DescriptionList.Item>
              {plan.held.length > 0 && (
                <DescriptionList.Item label="Did not come back" mono>
                  {fold(plan.held)}
                </DescriptionList.Item>
              )}
            </DescriptionList>
            <PlanNodes plan={plan} canOpen={canAct} />
            {canAct && <PlanJournal id={plan.id} />}
          </div>
        </Drawer.Body>
        {offer !== null && (
          <Drawer.Footer>
            {canAct ? (
              <Button variant="secondary" onClick={() => setAsked(offer)}>
                {OFFERS[offer].label}
              </Button>
            ) : (
              <Tooltip content="Operator role needed.">
                <span tabIndex={0}>
                  <Button variant="secondary" disabled>
                    {OFFERS[offer].label}
                  </Button>
                </span>
              </Tooltip>
            )}
          </Drawer.Footer>
        )}
      </Drawer>
      {asked !== null && canAct && (
        <ReasonDialog
          title={OFFERS[asked].title(name)}
          text={OFFERS[asked].text(plan, now)}
          max={STORE_TEXT_MAX}
          confirmLabel={OFFERS[asked].confirm}
          cancelLabel={OFFERS[asked].dismiss}
          intent={asked === 'cancel' ? 'danger' : undefined}
          returnFocus={heading}
          onConfirm={send}
          onClose={() => setAsked(null)}
        />
      )}
    </>
  );
}

/** The plan's nodes and their state now. An operator opens a node's page from its row. */
function PlanNodes({ plan, canOpen }: { plan: Plan; canOpen: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const rows = useMemo(() => {
    const byName = new Map(hosts.map((h) => [h.name, h]));
    return plan.hosts.flatMap((name) => byName.get(name) ?? []);
  }, [hosts, plan.hosts]);
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'name',
        label: 'Node',
        render: (h) => <span className="font-mono">{h.name}</span>,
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
          const state = slurmCellState(h);
          return state === 'none' ? '—' : <NodeStateBadge layer="slurm" state={state} />;
        },
      },
    ],
    []
  );
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Nodes</h3>
      {/* 10 a page, so the journal under it is in reach; cards on a phone, with no sideways scroll. */}
      <DataTable
        aria-label="Nodes"
        rows={rows}
        columns={columns}
        rowKey={(h) => h.name}
        rowHref={canOpen ? (h) => `/hosts/${h.name}` : undefined}
        pageSize={NODES_PAGE}
        mobileLayout="cards"
      />
    </section>
  );
}

/** The plan's entries, as the Journal shows them. Operators only: they hold reasons. */
function PlanJournal({ id }: { id: string }) {
  const query: JournalQuery = {
    text: '',
    chip: null,
    hosts: [],
    by: null,
    plan: id,
    since: 0,
    offset: 0,
    limit: JOURNAL_LIMIT,
  };
  const { page, loading, error } = useJournal(query);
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
