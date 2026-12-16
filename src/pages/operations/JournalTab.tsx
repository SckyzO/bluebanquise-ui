import {
  Avatar,
  Badge,
  Button,
  DataTable,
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
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../../app/role';
import { formatFull, useTimeZone } from '../../app/time';
import { badgeOf, JOURNAL_CHIPS, type JournalChip } from '../../data/journalKinds';
import type { JournalEntry, JournalQuery, Snapshot } from '../../data/model';
import { NodesetError, expand, fold } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';
import { journalParams, type JournalPeriod } from './params';
import { useJournal } from './useJournal';

const PAGE_SIZE = 25;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const PERIODS: { value: JournalPeriod; label: string; ms: number }[] = [
  { value: '24h', label: 'Last 24 hours', ms: DAY },
  { value: '7d', label: 'Last 7 days', ms: 7 * DAY },
  { value: '30d', label: 'Last 30 days', ms: 30 * DAY },
  { value: '90d', label: 'Last 90 days', ms: 90 * DAY },
];
const DEFAULT_PERIOD: JournalPeriod = '90d';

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

// The store reads an empty `hosts` as no filter. A group or a node set that holds no host must
// find nothing, so it sends a name no host has.
const NO_HOST = [''];

// The filters of the URL, which the page goes back to 1 on.
const FILTER_KEYS = ['jq', 'kind', 'period', 'node', 'group', 'by', 'since'] as const;

// The snapshot's clock to the minute: the window slides, but the table does not ask again at
// every tick.
const selectMinute = (s: Snapshot) => Math.floor(s.now / MINUTE) * MINUTE;
const selectHosts = (s: Snapshot) => s.hosts;

/** The Journal tab: what was done through BBUI, searchable. Operators only, as the store answers. */
export function JournalTab() {
  const { canAct } = useRole();
  if (!canAct) {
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
  const filters = journalParams(params);
  const now = useSnapshot(selectMinute);
  const hosts = useSnapshot(selectHosts);
  const timeZone = useTimeZone();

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
  const node = nodesOf(filters.node);
  const queried = useMemo<string[]>(() => {
    const ofNode = 'hosts' in node ? node.hosts : [];
    if (filters.group === null) return ofNode;
    const ofGroup = hosts.filter((h) => h.group === filters.group).map((h) => h.name);
    const both = ofNode.length === 0 ? ofGroup : ofGroup.filter((h) => ofNode.includes(h));
    return both.length === 0 ? NO_HOST : both;
    // `node` follows `filters.node`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosts, filters.group, filters.node]);

  // The page goes back to 1 when a filter changes: it is kept with the filters it was chosen for.
  const filterKey = JSON.stringify(filters);
  const [chosen, setChosen] = useState({ key: filterKey, page: 1 });
  const page = chosen.key === filterKey ? chosen.page : 1;

  const period = PERIODS.find((p) => p.value === filters.period)!;
  const query: JournalQuery = {
    text: filters.text,
    chip: filters.chip,
    hosts: queried,
    by: filters.by,
    // A later `?since` wins over the period.
    since: Math.max(now - period.ms, filters.since ?? 0),
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  };
  const { page: answer, loading, error } = useJournal(query);

  const columns = useMemo<ColumnDef<JournalEntry>[]>(
    () => [
      {
        key: 'at',
        label: 'When',
        width: '12rem',
        render: (e) => <span className="whitespace-nowrap">{formatFull(e.at, timeZone)}</span>,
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
        render: (e) => (
          <span className="inline-flex items-center gap-2">
            <Avatar name={e.by} size="xs" />
            {e.by}
          </span>
        ),
      },
    ],
    [timeZone]
  );

  const clear = () => change(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])));
  const authors = withCurrent(answer?.authors ?? [], filters.by);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <SearchInput
          aria-label="Search the journal"
          placeholder="Search the text, the part, the serial, the ticket, the author or a node"
          value={filters.text}
          onChange={(v) => change({ jq: v })}
        />
        <p className="text-xs text-(--color-text-secondary)">
          What was done through BBUI. Commands run from a shell are in the packs&apos; AUDIT lines,
          on Logs.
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
          options={PERIODS.map(({ value, label }) => ({ value, label }))}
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
        {filters.since !== null && (
          <Tag onRemove={() => change({ since: null })}>Since your visit</Tag>
        )}
      </div>
      <DataTable
        aria-label="Journal"
        manual
        rows={answer?.entries ?? []}
        rowCount={answer?.total ?? 0}
        columns={columns}
        rowKey={(e) => e.id}
        pageSize={PAGE_SIZE}
        page={page}
        onPageChange={(p) => setChosen({ key: filterKey, page: p })}
        loading={loading}
        error={error}
        emptyTitle="Nothing in the journal for these filters."
        emptyAction={
          <Button variant="secondary" onClick={clear}>
            Clear filters
          </Button>
        }
      />
    </div>
  );
}

// A node on its own opens its Events tab, or its Inventory tab for a logbook entry, where the
// repairs are kept; a set opens the Hosts page on it. An action on no host has no link.
function nodeHref(entry: JournalEntry): string | null {
  if (entry.hosts.length === 0) return null;
  if (entry.hosts.length > 1) return `/hosts?${new URLSearchParams({ q: fold(entry.hosts) })}`;
  const tab = entry.kind === 'logbook' ? 'inventory' : 'events';
  return `/hosts/${entry.hosts[0]}?tab=${tab}`;
}

function What({ entry }: { entry: JournalEntry }) {
  const set = fold(entry.hosts);
  const href = nodeHref(entry);
  // An action leads with its name, the reason after it; a note or a logbook entry is its text.
  const lead = [entry.action, entry.text].filter((part) => part !== null && part !== '').join(': ');
  const said = [
    lead,
    entry.part === null ? null : `part ${entry.part}`,
    entry.serial === null ? null : `serial ${entry.serial}`,
    entry.ticket,
  ].filter((part) => part !== null && part !== '');
  return (
    <span className="break-words">
      {href !== null && (
        <>
          <Link href={href} className="font-mono">
            {set}
          </Link>{' '}
        </>
      )}
      {said.join(', ')}
    </span>
  );
}
