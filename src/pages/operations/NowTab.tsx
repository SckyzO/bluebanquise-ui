// The Now tab (spec §5): the stage counters, what Now leaves out, the filters and the table of what
// needs a person. The filters live in the address, so a link opens the same view. Take it and Take
// over… claim nodes in the store, through `useStoreWrite`'s role gate.
import {
  Button,
  Link,
  Modal,
  SearchInput,
  SegmentedControl,
  Select,
  Tag,
} from '@sckyzo/cosmos-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { focusIfLost } from '../../app/focus';
import { USER, useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { Board, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { joinNames } from '../../data/production';
import { useSnapshot, useSource } from '../../data/source';
import { ItemsTable } from './ItemsTable';
import { nowParams, type NowFilters } from './params';
import { filterRows, whoCounts } from './rows';
import { StageCounters } from './StageCounters';
import { StaleNotices } from './StaleNotices';
import type { NowData } from './useOperations';

type NowKey = 'stage' | 'who' | 'groupby' | 'q' | 'since';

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

interface Holder {
  user: string;
  /** Their first claim on the nodes. */
  since: number;
}

/** Who else holds some of `hosts`, by name, as the board says now. */
function othersOn(hosts: readonly string[], board: Board): Holder[] {
  const since = new Map<string, number>();
  for (const name of hosts) {
    const claim = board.claimByHost.get(name);
    if (claim === undefined || claim.by === board.me.user) continue;
    since.set(claim.by, Math.min(since.get(claim.by) ?? Infinity, claim.since));
  }
  return [...since]
    .map(([user, at]) => ({ user, since: at }))
    .sort((a, b) => (a.user < b.user ? -1 : a.user > b.user ? 1 : 0));
}

/** The host spec's question, for one holder or several. */
function TakeOverDialog({
  hosts,
  holders,
  onClose,
  onConfirm,
}: {
  hosts: string[];
  holders: Holder[];
  onClose(): void;
  onConfirm(): void;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  // Its opener goes with the claim it takes: the page's heading takes the focus, not <body>.
  useEffect(() => focusIfLost, []);
  const nodes = fold(hosts);
  const [only] = holders;
  const message =
    holders.length === 1
      ? `${only.user} is on ${nodes} since ${formatWhen(only.since, now, timeZone)}. Take over?`
      : `${joinNames(holders.map((h) => h.user))} are on these nodes. Take over?`;
  return (
    <Modal.Alert
      open
      intent="warning"
      layout="horizontal"
      title={`Take over ${nodes}`}
      message={message}
      cancelLabel="Cancel"
      labels={{ confirm: 'Take over' }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

/** The Now tab, on the data the page read for it. */
export function NowTab({ ops }: { ops: NowData }) {
  const { canAct } = useRole();
  // Operators and admins read the free text; a viewer, states and names.
  const canRead = canAct;
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const [params, setParams] = useSearchParams();
  const filters = nowParams(params);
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
  const setGroup = (groupby: string) => change({ groupby: groupby === 'cause' ? null : groupby });

  const rows = filterRows(stages.rows, filters, canRead);
  // Each choice counts what it would show, under the stage and the search.
  const counts = whoCounts(filterRows(stages.rows, { ...filters, who: 'all' }, canRead));
  const whoOptions = (Object.keys(WHO_LABELS) as NowFilters['who'][]).map((value) => ({
    value,
    label: WHO_LABELS[value],
    badge: counts[value],
  }));

  // Take over… asks about the row's nodes; who holds them is read live, so the question says the
  // board as it is. A role that cannot write, or nodes nobody else holds any more, closes it and
  // sends nothing. Set while rendering, as the page does for its note dialog.
  const [asked, setAsked] = useState<string[] | null>(null);
  const holders = asked === null ? [] : othersOn(asked, board);
  if (asked !== null && (!canAct || holders.length === 0)) setAsked(null);

  // The toast names the nodes the store took (D17), as it says: someone may have taken some of
  // them since the board was read. A claim that went through takes its button with it, as the row
  // changes: the focus then goes to the page's heading rather than <body> (R-F3). Counted, so each
  // claim runs the effect once, after the commit that removed the button.
  const [claimed, setClaimed] = useState(0);
  useEffect(() => {
    if (claimed > 0) focusIfLost();
  }, [claimed]);
  const claim = (hosts: string[], takeOver: boolean) => {
    const done = (taken: string[]) =>
      taken.length === 0
        ? { warning: `Already taken: ${fold(hosts)}` }
        : `You are on ${fold(taken)}`;
    if (storeWrite(done, () => store.claim(hosts, USER, takeOver))) setClaimed((n) => n + 1);
  };

  const lastVisit = board.me.lastVisit;
  const nothing = stages.rows.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {filters.sinceVisit && (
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
        stage={filters.stage}
        onStage={(stage) => change({ stage })}
      />
      <StaleNotices stale={ops.stale} />
      <div className="flex flex-wrap items-center gap-3">
        {/* Below sm the segmented control does not fit: a menu there, as on the Overview's map. */}
        <div className="w-full sm:hidden">
          <Select
            aria-label="Who"
            options={whoOptions.map((o) => ({ value: o.value, label: `${o.label} (${o.badge})` }))}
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
        {/* A menu at every width: the grouping is a view, not a filter as important as who. */}
        <Select
          aria-label="Group by"
          options={GROUP_OPTIONS}
          value={filters.groupby}
          onChange={(e) => setGroup(e.target.value)}
          fullWidth={false}
        />
        <SearchInput
          aria-label="Filter nodes, causes, people"
          placeholder="Filter nodes, causes, people…"
          className="w-full sm:ms-auto sm:w-64"
          value={filters.q}
          onChange={(q) => change({ q })}
        />
      </div>
      <ItemsTable
        rows={rows}
        canAct={canAct}
        canRead={canRead}
        onTake={(hosts) => claim(hosts, false)}
        onTakeOver={(row) => setAsked(row.hosts)}
        emptyTitle={nothing ? 'Nothing to handle' : 'Nothing for these filters'}
        emptyDescription={nothing ? NOTHING : undefined}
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
      {asked !== null && holders.length > 0 && canAct && (
        <TakeOverDialog
          hosts={asked}
          holders={holders}
          onClose={() => setAsked(null)}
          onConfirm={() => {
            setAsked(null);
            claim(asked, true);
          }}
        />
      )}
    </div>
  );
}
