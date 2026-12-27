// The Now tab (spec §5): the stage counters, what Now leaves out, the filters and the table of what
// needs a person, and the issue panel of the row opened. The filters and the panel live in the
// address, so a link opens the same view. Take it and Take over… claim nodes in the store, through
// its queue (`useStoreQueue`).
import { Button, Link, SearchInput, SegmentedControl, Select, Tag } from '@sckyzo/cosmos-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { focusIfLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { useStoreQueue } from '../../components/useStoreWrite';
import { knownFacts } from '../../data/inventoryFacts';
import type { Snapshot } from '../../data/model';
import { noDataText, waitingForStore } from '../../data/noData';
import { MAINTENANCE_MAX } from '../../data/production';
import { useSnapshot, useSource } from '../../data/source';
import { focusMoved, othersOn, useClaim } from './claim';
import { IssuePanel } from './IssuePanel';
import { ItemsTable } from './ItemsTable';
import { missingTitle } from './missing';
import { nowGroups, nowParams, nowStages, type NowFilters } from './params';
import { rowHolding } from './rowFocus';
import { filterRows, whoCounts } from './rows';
import { StageCounters } from './StageCounters';
import { StaleNotices } from './StaleNotices';
import { TakeOverDialog } from './TakeOverDialog';
import type { NowData } from './useOperations';

type NowKey = 'stage' | 'who' | 'groupby' | 'q' | 'since' | 'issue';

const WHO_LABELS: Record<NowFilters['who'], string> = {
  all: 'All',
  mine: 'Mine',
  unclaimed: 'Unclaimed',
};

const GROUP_OPTIONS: { value: NowFilters['groupby']; label: string }[] = [
  { value: 'cause', label: 'Group by cause' },
  { value: 'person', label: 'Group by person' },
  { value: 'rack', label: 'Group by rack' },
];

const NOTHING =
  'No node is in error, drained, down or in maintenance, and no alert fires on a host.';

const selectNow = (s: Snapshot) => s.now;
const selectReads = (s: Snapshot) => s.reads;
const selectHosts = (s: Snapshot) => s.hosts;

/** The Now tab, on the data the page read for it. */
export function NowTab({ ops }: { ops: NowData }) {
  // Operators and admins read the free text; a viewer, states and names.
  const { canRead, canWrite } = useRole();
  const { can } = useSource();
  const claim = useClaim(useStoreQueue());
  const now = useSnapshot(selectNow);
  const nodes = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const known = useMemo(() => knownFacts(nodes), [nodes]);
  const timeZone = useTimeZone();
  const [params, setParams] = useSearchParams();
  const filters = nowParams(params, can);
  const { stages, board } = ops;

  // A default leaves the address: `null` or '' removes the parameter.
  const change = (changes: Partial<Record<NowKey, string | null>>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true }
    );
  const setWho = (who: string) => change({ who: who === 'all' ? null : who });
  // With no rack in the inventory, a link to Group by rack splits no row: it is the default.
  const groups = nowGroups(can);
  const groupOptions = GROUP_OPTIONS.filter(
    (o) => groups.includes(o.value) && (o.value !== 'rack' || known.has('rack'))
  );
  const groupby = groupOptions.find((o) => o.value === filters.groupby)?.value ?? 'cause';
  const setGroup = (value: string) => change({ groupby: value === 'cause' ? null : value });

  const rows = filterRows(stages.rows, filters, canRead);
  // Each choice counts what it would show, under the stage and the search.
  const counts = whoCounts(filterRows(stages.rows, { ...filters, who: 'all' }, canRead));
  // Before the store has said who is on what, only All has a count.
  const unanswered = waitingForStore(can, reads);
  const whoOptions = (Object.keys(WHO_LABELS) as NowFilters['who'][]).map((value) => ({
    value,
    label: WHO_LABELS[value],
    badge: unanswered === null || value === 'all' ? counts[value] : undefined,
  }));

  // Take over… asks about the row's nodes; who holds them is read live, so the question says the
  // board as it is. A role that cannot write, or nodes nobody else holds any more, closes it and
  // sends nothing. Set while rendering, as the page does for its note dialog. `from` had the focus
  // when it was asked.
  const [asked, setAsked] = useState<{ hosts: string[]; from: Element | null } | null>(null);
  const holders = asked === null ? [] : othersOn(asked.hosts, board);
  if (asked !== null && (!canWrite || holders.length === 0)) setAsked(null);

  // A claim that went through takes its button with it, as the row changes: the focus goes to the
  // row that holds the first node taken, while the filters show it, else to the page's heading
  // rather than <body> (R-F3). It stays where the user put it while the store was answering. A new
  // object for each claim, so each runs the effect once, after the commit that removed the button:
  // the store publishes before it answers.
  const [claimed, setClaimed] = useState<{ node?: string; from: Element | null } | null>(null);
  useEffect(() => {
    if (claimed === null || focusMoved(claimed.from)) return;
    const row = claimed.node === undefined ? null : rowHolding(claimed.node);
    if (row !== null) row.focus();
    else focusIfLost();
  }, [claimed]);
  const take = async (hosts: string[], takeOver: boolean, from = document.activeElement) => {
    const taken = await claim(hosts, takeOver);
    if (taken !== null) setClaimed({ node: taken[0], from });
  };

  const lastVisit = board.me.lastVisit;
  const nothing = stages.rows.length === 0;
  // An empty table says that there is nothing only while all it reads has fresh data: what an issue
  // waits for is all that Now reads, a maintenance included.
  const all = ops.waiting.detected ?? null;
  // Who is on the rows of the stage, a maintenance included, is the store's to say. A pick of who
  // leaves them all out for want of it alone; a search, which reads people too, may want a pack.
  const ofStage = stages.rows.some((r) => filters.stage === null || r.stage === filters.stage);
  const people = unanswered !== null && ofStage ? { ...unanswered, since: null } : null;
  const waiting =
    (filters.who === 'all' ? null : people) ??
    (filters.stage === null ? all : ops.waiting[filters.stage]) ??
    people ??
    (nothing ? all : null);
  const [emptyTitle, emptyDescription] =
    waiting !== null
      ? [
          missingTitle(waiting, now, timeZone),
          waiting.since === null ? noDataText(waiting) : undefined,
        ]
      : nothing
        ? ['Nothing to handle', NOTHING]
        : ['Nothing for these filters', undefined];
  const searched = can.store ? 'Filter nodes, causes, people' : 'Filter nodes, causes';

  return (
    <div className="flex flex-col gap-4">
      {/* Before the store has said when the last visit was, nothing is marked since it. */}
      {filters.sinceVisit && unanswered === null && (
        <div>
          <Tag onRemove={() => change({ since: null })}>
            {lastVisit === null
              ? 'In the last 24 hours'
              : `Since your visit, ${formatWhen(lastVisit, now, timeZone)}`}
          </Tag>
        </div>
      )}
      <StageCounters
        counters={stages.counters}
        stages={nowStages(can)}
        waiting={ops.waiting}
        stage={filters.stage}
        onStage={(stage) => change({ stage })}
      />
      <StaleNotices stale={ops.stale} />
      {ops.tooMany !== null && (
        <p className="text-sm">
          The first {MAINTENANCE_MAX} of {ops.tooMany} hosts in maintenance show who and why
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {can.store && (
          <>
            {/* Below sm the segmented control does not fit: a menu there, as on the Overview's map. */}
            <div className="w-full sm:hidden">
              <Select
                aria-label="Who"
                options={whoOptions.map((o) => ({
                  value: o.value,
                  label: o.badge === undefined ? o.label : `${o.label} (${o.badge})`,
                }))}
                value={filters.who}
                onChange={(e) => setWho(e.target.value)}
              />
            </div>
            <div className="hidden sm:block">
              <SegmentedControl
                aria-label="Who"
                options={whoOptions}
                value={filters.who}
                onChange={setWho}
              />
            </div>
          </>
        )}
        {/* A menu at every width: the grouping is a view, not a filter as important as who. With one
            way to group, there is nothing to choose. */}
        {groupOptions.length > 1 && (
          <Select
            aria-label="Group by"
            options={groupOptions}
            value={groupby}
            onChange={(e) => setGroup(e.target.value)}
            fullWidth={false}
          />
        )}
        <SearchInput
          aria-label={searched}
          placeholder={`${searched}…`}
          className="w-full sm:ms-auto sm:w-64"
          value={filters.q}
          onChange={(q) => change({ q })}
        />
      </div>
      <ItemsTable
        rows={rows}
        details={ops.details}
        canWrite={canWrite}
        canRead={canRead}
        onTake={(hosts) => take(hosts, false)}
        onTakeOver={(row) => setAsked({ hosts: row.hosts, from: document.activeElement })}
        // The panel opens on the row's first node, and finds the whole item from it.
        onOpen={(row) => change({ issue: row.hosts[0] })}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        // The grouping and the window are not filters: they stay.
        emptyAction={
          nothing ? undefined : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => change({ stage: null, who: null, q: null })}
            >
              Clear filters
            </Button>
          )
        }
      />
      {/* In no item, so in no row: said under the table (spec §3). */}
      {ops.hostless > 0 && (
        <p className="text-sm">
          {ops.hostless === 1 ? '1 firing alert is' : `${ops.hostless} firing alerts are`} not about
          a host: <Link href="/alerts">Alerts</Link>
        </p>
      )}
      {asked !== null && holders.length > 0 && canWrite && (
        <TakeOverDialog
          hosts={asked.hosts}
          holders={holders}
          onClose={() => setAsked(null)}
          onConfirm={() => {
            setAsked(null);
            void take(asked.hosts, true, asked.from);
          }}
        />
      )}
      {filters.issue !== null && (
        <IssuePanel node={filters.issue} ops={ops} onClose={() => change({ issue: null })} />
      )}
    </div>
  );
}
