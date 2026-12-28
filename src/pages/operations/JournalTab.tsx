import {
  Badge,
  Button,
  EmptyState,
  Input,
  Link,
  SearchInput,
  SegmentedControl,
  Select,
  Tag,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { Lock } from 'lucide-react';
import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../../app/role';
import { usePartState } from '../../app/site';
import { formatDayTime, formatWhen, useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import { AppTable, type AppTableProps } from '../../components/table/AppTable';
import { Moment, Person } from '../../components/table/cells';
import { useRemoveText } from '../../components/useRemoveText';
import { badgeOf, JOURNAL_CHIPS, type JournalChip } from '../../data/journalKinds';
import type { JournalEntry, JournalQuery, Snapshot } from '../../data/model';
import { NodesetError, expand, fold } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';
import { DEFAULT_PERIOD, PERIODS, PERIOD_KEYS, journalParams } from './params';
import { EntryWords } from './EntryWords';
import { removable } from './removable';
import { useJournal } from './useJournal';

const PAGE_SIZE = 25;
const MINUTE = 60_000;
const CHIP_LABELS: Record<JournalChip, string> = {
  notes: 'Notes',
  maintenances: 'Maintenances',
  logbook: 'Logbook',
  actions: 'Actions',
};
const KIND_OPTIONS = [
  { value: 'all', label: 'All' },
  ...JOURNAL_CHIPS.map((chip) => ({ value: chip, label: CHIP_LABELS[chip] })),
];

// The filters of the URL, which the page goes back to 1 on.
const FILTER_KEYS = ['jq', 'kind', 'period', 'node', 'group', 'by', 'since'] as const;

// The snapshot's clock to the minute: the window slides, but the table does not ask again at
// every tick.
const selectMinute = (s: Snapshot) => Math.floor(s.now / MINUTE) * MINUTE;
const selectHosts = (s: Snapshot) => s.hosts;

/** The Journal tab: what was done through BBUI, searchable. Operators only, as the store answers. */
export function JournalTab() {
  const { canRead } = useRole();
  if (!canRead) {
    return (
      <EmptyState
        icon={Lock}
        intent="warning"
        title="The journal is locked"
        description="The journal holds notes and reasons: operators only."
      />
    );
  }
  return <JournalBody />;
}

/** Names the node set of the field, or says why it does not read. */
function nodesOf(text: string): { hosts: string[] } | { error: string } {
  if (text.trim() === '') return { hosts: [] };
  try {
    return { hosts: expand(text) };
  } catch (e) {
    if (e instanceof NodesetError) return { error: e.message };
    throw e;
  }
}

// An option the URL asks for stays on the list, so the select does not show another one.
function withCurrent(values: string[], current: string | null): string[] {
  return current === null || values.includes(current) ? values : [...values, current].sort();
}

function JournalBody() {
  const [params, setParams] = useSearchParams();
  const parsed = journalParams(params);
  const now = useSnapshot(selectMinute);
  const hosts = useSnapshot(selectHosts);

  const change = (changes: Partial<Record<(typeof FILTER_KEYS)[number], string | null>>) =>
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

  const groups = useMemo(() => [...new Set(hosts.map((h) => h.group))].sort(), [hosts]);
  // A group the inventory does not have opens the default view, as an unknown kind or period does.
  const filters = {
    ...parsed,
    group: parsed.group !== null && groups.includes(parsed.group) ? parsed.group : null,
  };
  const node = useMemo(() => nodesOf(filters.node), [filters.node]);
  // The hosts to ask for: none is no filter; null is a group and a node with no host in common,
  // which finds nothing and is not sent (the store reads an empty list as no filter).
  const queried = useMemo<string[] | null>(() => {
    const ofNode = 'hosts' in node ? node.hosts : [];
    if (filters.group === null) return ofNode;
    const ofGroup = hosts.filter((h) => h.group === filters.group).map((h) => h.name);
    if (ofNode.length === 0) return ofGroup;
    const wanted = new Set(ofNode);
    const both = ofGroup.filter((h) => wanted.has(h));
    return both.length === 0 ? null : both;
  }, [hosts, filters.group, node]);

  // The page goes back to 1 when a filter changes: it is kept with the filters it was chosen for.
  const filterKey = JSON.stringify(filters);
  const [chosen, setChosen] = useState({ key: filterKey, page: 1 });
  const page = chosen.key === filterKey ? chosen.page : 1;

  const windowStart = now - PERIODS[filters.period].ms;
  // A later `?since` wins over the period.
  const sinceLeads = filters.since !== null && filters.since > windowStart;
  const query: JournalQuery | null =
    queried === null
      ? null
      : {
          text: filters.text,
          chip: filters.chip,
          hosts: queried,
          by: filters.by,
          plan: null,
          since: sinceLeads ? filters.since! : windowStart,
          offset: (page - 1) * PAGE_SIZE,
          limit: PAGE_SIZE,
        };
  // The window the user chose: the visit's time while it leads, else the period the clock slides.
  const windowChosen = sinceLeads ? filters.since! : filters.period;
  const { page: answer, loading, error } = useJournal(query, windowChosen);
  // A write can leave the page past the last one: go back to the last, which asks again. Set while
  // rendering, as the Operations page does for its dialog.
  const last = Math.max(1, Math.ceil((answer?.total ?? 0) / PAGE_SIZE));
  if (page > last) setChosen({ key: filterKey, page: last });

  const clear = () => change(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])));
  const filtered = JSON.stringify(filters) !== JSON.stringify(journalParams(new URLSearchParams()));
  const noteId = useId();
  const hasLogs = usePartState('loki') === 'read';
  const authors = withCurrent(answer?.authors ?? [], filters.by);
  const { canRemoveText } = useRole();
  const { menuOf, dialog } = useRemoveText();
  const more = (entry: JournalEntry) => {
    const text = removable(entry);
    return text === null ? null : menuOf(text);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <SearchInput
          aria-label="Search the journal"
          aria-describedby={noteId}
          placeholder="Search the action, the text, the part, the serial, the ticket, the author or a node"
          value={filters.text}
          onChange={(v) => change({ jq: v })}
        />
        <p id={noteId} className="text-xs text-(--color-text-secondary)">
          What was done through BBUI.
          {hasLogs && " Commands run from a shell are in the packs' AUDIT lines, on Logs."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <SegmentedControl
          aria-label="Kind"
          options={KIND_OPTIONS}
          value={filters.chip ?? 'all'}
          onChange={(v) => change({ kind: v === 'all' ? null : v })}
        />
        <Select
          label="Period"
          options={PERIOD_KEYS.map((value) => ({ value, label: PERIODS[value].label }))}
          value={filters.period}
          onChange={(e) =>
            change({ period: e.target.value === DEFAULT_PERIOD ? null : e.target.value })
          }
        />
        <Input
          label="Node"
          className="font-mono"
          placeholder="c[001-004]"
          value={filters.node}
          autoComplete="off"
          spellCheck={false}
          error={'error' in node ? node.error : undefined}
          onChange={(e) => change({ node: e.target.value })}
        />
        <Select
          label="Group"
          options={[
            { value: '', label: 'All groups' },
            ...withCurrent(groups, filters.group).map((g) => ({ value: g, label: g })),
          ]}
          value={filters.group ?? ''}
          onChange={(e) => change({ group: e.target.value })}
        />
        <Select
          label="Person"
          options={[
            { value: '', label: 'Everyone' },
            ...authors.map((a) => ({ value: a, label: a })),
          ]}
          value={filters.by ?? ''}
          onChange={(e) => change({ by: e.target.value })}
        />
        {sinceLeads && <Tag onRemove={() => change({ since: null })}>Since your visit</Tag>}
      </div>
      <JournalTable
        aria-label="Journal"
        manual
        rows={answer?.entries ?? []}
        rowCount={answer?.total ?? 0}
        pageSize={PAGE_SIZE}
        // The rows are one page of what the store has: the table cannot tell by them.
        pagination={(answer?.total ?? 0) > PAGE_SIZE}
        page={page}
        onPageChange={(p) => setChosen({ key: filterKey, page: p })}
        loading={loading}
        error={error}
        emptyTitle="Nothing in the journal for these filters."
        emptyAction={
          filtered ? (
            <Button variant="secondary" onClick={clear}>
              Clear filters
            </Button>
          ) : undefined
        }
        // No column at all for whoever can remove nothing.
        more={canRemoveText ? more : undefined}
      />
      {dialog}
    </div>
  );
}

const COLUMNS: ColumnDef<JournalEntry>[] = [
  {
    key: 'at',
    label: 'When',
    width: '9.25rem',
    render: (e) => <When at={e.at} />,
  },
  {
    key: 'kind',
    label: 'Kind',
    width: '8rem',
    render: (e) => <Badge>{badgeOf(e.kind, e.action)}</Badge>,
  },
  {
    key: 'what',
    label: 'What',
    minWidth: '14rem',
    render: (e) => <What entry={e} />,
  },
  {
    key: 'by',
    label: 'Who',
    width: '9rem',
    render: (e) => <Person user={e.by} />,
  },
];

const moreColumn = (more: (entry: JournalEntry) => ReactNode): ColumnDef<JournalEntry> => ({
  key: 'more',
  label: <span className="sr-only">More</span>,
  width: '4rem',
  align: 'end',
  render: more,
});

// The plan panel's columns, to fit a drawer: no Kind (a plan's entries are all plan entries), and
// who wrote it under what they wrote.
const COMPACT_COLUMNS: ColumnDef<JournalEntry>[] = [
  {
    key: 'at',
    label: 'When',
    width: '9.25rem',
    render: (e) => <When at={e.at} />,
  },
  {
    key: 'what',
    label: 'What',
    render: (e) => (
      <span className="flex flex-col items-start gap-1">
        <What entry={e} />
        <span className="text-xs text-(--color-text-secondary)">
          <Person user={e.by} />
        </span>
      </span>
    ),
  },
];

/**
 * The Journal's table: the tab's, and with `compact` a plan's entries in the plan panel. The rows, the paging and the empty state are the caller's. An
 * `error` beside rows is a refresh that failed: it is said above them, where the table would put it
 * in their place. `more` draws the "…" of an entry, in a last column whose name is only heard, or
 * at the end of its card.
 */
export function JournalTable({
  compact = false,
  error = null,
  more,
  ...props
}: Omit<AppTableProps<JournalEntry>, 'columns' | 'rowKey' | 'place' | 'phone'> & {
  compact?: boolean;
  more?: (entry: JournalEntry) => ReactNode;
}) {
  const now = useSnapshot(selectMinute);
  const timeZone = useTimeZone();
  const { user } = useRole();
  const columns = useMemo(() => {
    const shown = compact ? COMPACT_COLUMNS : COLUMNS;
    return more === undefined ? shown : [...shown, moreColumn(more)];
  }, [compact, more]);
  // The text wraps, whole: no other page has it.
  const phone = useCallback(
    (e: JournalEntry) => ({
      first: (
        <>
          <What entry={e} />
          {more?.(e)}
        </>
      ),
      wraps: true,
      second: [
        formatWhen(e.at, now, timeZone),
        ...(compact ? [] : [badgeOf(e.kind, e.action)]),
        e.by === user ? 'you' : e.by,
      ].join(' · '),
    }),
    [compact, more, now, timeZone, user]
  );
  const hasRows = props.rows.length > 0;
  return (
    <>
      <RefreshError error={hasRows ? error : null} />
      <AppTable
        {...props}
        place={compact ? 'card' : 'page'}
        error={hasRows ? null : error}
        columns={columns}
        phone={phone}
        rowKey={idOf}
      />
    </>
  );
}

// With no year: the entries are all past, so a date reads as its latest occurrence, and its title
// has the year.
function When({ at }: { at: number }) {
  return <Moment at={at} now={useSnapshot(selectMinute)} />;
}

const idOf = (entry: JournalEntry) => entry.id;

// A node on its own opens its Journal, where its notes, logbook entries and events are kept;
// a set opens the Hosts page on it. An action on no host has no link.
function nodeHref(entry: JournalEntry): string | null {
  if (entry.hosts.length === 0) return null;
  if (entry.hosts.length > 1) return `/hosts?${new URLSearchParams({ nodes: fold(entry.hosts) })}`;
  return `/hosts/${entry.hosts[0]}/journal`;
}

function What({ entry }: { entry: JournalEntry }) {
  const timeZone = useTimeZone();
  const set = fold(entry.hosts);
  const href = nodeHref(entry);
  return (
    <span className="break-words">
      {href !== null && (
        <>
          <Link href={href} className="font-mono">
            {set}
          </Link>{' '}
        </>
      )}
      <EntryWords entry={entry} when={(at) => formatDayTime(at, timeZone)} />
    </span>
  );
}
