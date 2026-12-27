// Now's table (spec §5): one row per item, part of one, or return; its stage, what it is, its
// nodes, its age, who is on it, its last update, and the action it offers. A click, or Enter, on a
// row opens its panel. A viewer reads no free text (types.ts): the public titles, and who, when and
// the kind of an update. A row is keyed by its node set, never by its cause, which carries reasons.
import {
  Avatar,
  AvatarGroup,
  Badge,
  Button,
  DataTable,
  Link,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { useMemo, type ReactNode } from 'react';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { OperatorButton } from '../../components/OperatorButton';
import { RefreshError } from '../../components/RefreshError';
import { SeverityBadge } from '../../components/SeverityBadge';
import { useConfig, type OperationsConfig } from '../../config';
import type { HostDetail, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { NO_UPDATE_TONE, ageTone, formatDuration, noUpdateText } from './age';
import { oldDetails } from './oldDetails';
import { nodeCount } from './planned';
import { rowKeyOf } from './rowFocus';
import { STAGE_ORDER, freeHosts, holderNames, titleOf } from './rows';
import { STAGE_INTENT } from './stageIntent';
import type { LastUpdate, Row } from './stages';
import type { Chip, Stage } from './types';

const PAGE_SIZE = 25;

// The table fits a 1280 px page with the sidebar open, with no inner scroll (R-F4): about 950 px,
// less the 15 to 17 px main's scrollbar takes on Windows and Linux, so 933. Stage, Nodes, Age
// and Who take lengths; What and Last update, the only auto columns, share the rest, each at least
// this (DataTable gives every auto column the largest minWidth).
// 8 + 9 + 6.5 + 8 rem, 2 × 10 rem and the 96 px action column: 920 px.
const SHARED_MIN = '10rem';

const STAGE_LABELS: Record<Stage, string> = {
  detected: 'Detected',
  taken: 'Taken',
  maintenance: 'Maintenance',
  back: 'Back',
};

const ACTION_LABELS: Record<NonNullable<Row['action']>, string> = {
  take: 'Take it',
  takeOver: 'Take over…',
  finish: 'Finish',
};

// A note or a logbook entry has no event name: its kind says what it is.
const KIND_WORDS: Record<string, string> = {
  note: 'note',
  logbook: 'logbook entry',
  plan: 'plan',
};

const selectNow = (s: Snapshot) => s.now;

// What a return to production reads in: done work recedes, its Stage badge aside (and the
// avatars, which keep their color). A drain that repeats its row does too.
const MUTED = 'text-(--color-text-secondary)';

/**
 * The row's item when the row holds all its nodes; null for a part of one, or a return. Its racks
 * and its other signals are counted on the whole item.
 */
const wholeItem = (row: Row) =>
  row.item !== null && row.hosts.length === row.item.hosts.length ? row.item : null;

/** A node's state on its layer where the chip is one; an alert's severity otherwise. */
export function ChipBadge({ chip }: { chip: Chip }) {
  switch (chip) {
    case 'Error':
      return <NodeStateBadge layer="sup" state="error" />;
    case 'Maintenance':
      return <NodeStateBadge layer="sup" state="maintenance" />;
    case 'Drained':
      return <NodeStateBadge layer="slurm" state="drain" />;
    case 'Down':
      return <NodeStateBadge layer="slurm" state="down" />;
    case 'Critical':
      return <SeverityBadge severity="critical" />;
    case 'Warning':
      return <SeverityBadge severity="warning" />;
    case 'Info':
      return <SeverityBadge severity="info" />;
  }
}

function StageCell({ row }: { row: Row }) {
  return (
    <span>
      <Badge intent={STAGE_INTENT[row.stage]}>{STAGE_LABELS[row.stage]}</Badge>
      {row.who.mine && <span className="sr-only">, yours</span>}
    </span>
  );
}

function What({
  row,
  old,
  canRead,
  now,
  timeZone,
}: {
  row: Row;
  /** Why what the row says of its maintenance is old, null when it is not. */
  old: string | null;
  canRead: boolean;
  now: number;
  timeZone: string | undefined;
}) {
  const { item } = row;
  const whole = wholeItem(row);
  const silencedUntil = item?.silencedUntil ?? null;
  // Each other signal by its name, never its reason: a viewer reads them too.
  const facts = [
    whole !== null && whole.also.length > 0
      ? `Also: ${whole.also.map((a) => `${a.label} (${a.count})`).join(', ')}`
      : null,
    silencedUntil !== null ? `Silenced until ${formatWhen(silencedUntil, now, timeZone)}` : null,
  ].filter((fact) => fact !== null);
  // The chip and the title on one line where they fit; past that, the title goes under the chip
  // whole, never squeezed beside it into a column of syllables. The second line (spec §5: "New",
  // then the facts) keeps to one line, each fact whole in its title. A return recedes: it is done.
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {item !== null && <ChipBadge chip={item.chip} />}
        <span className={`min-w-0 font-medium wrap-anywhere ${row.stage === 'back' ? MUTED : ''}`}>
          {titleOf(row, canRead)}
        </span>
      </span>
      {(row.isNew || facts.length > 0) && (
        <span className="flex min-w-0 items-center gap-x-3 text-xs text-(--color-text-secondary)">
          {row.isNew && (
            <span className="shrink-0">
              <Badge size="sm" intent="brand">
                New
              </Badge>
            </span>
          )}
          {facts.length > 0 && (
            <span className="min-w-0 truncate">
              {facts.map((fact, i) => (
                <span key={fact} title={fact} className={i > 0 ? 'ms-3' : undefined}>
                  {fact}
                </span>
              ))}
            </span>
          )}
        </span>
      )}
      <RefreshError error={old} />
    </span>
  );
}

/** "c[129-160] (r05, 32)": the set, the racks that name the item, the count. */
function Nodes({ row }: { row: Row }) {
  const whole = wholeItem(row);
  const racks = whole?.racks ?? [];
  const outside = whole?.outside ?? 0;
  const where = [
    racks.length > 0 ? racks.join(', ') + (outside > 0 ? ` + ${nodeCount(outside)}` : '') : null,
    row.hosts.length > 1 ? String(row.hosts.length) : null,
  ].filter((part) => part !== null);
  return (
    <span className={`break-words ${row.stage === 'back' ? MUTED : ''}`}>
      <span className="font-mono">{fold(row.hosts)}</span>
      {where.length > 0 && ` (${where.join(', ')})`}
    </span>
  );
}

function Age({
  row,
  now,
  timeZone,
  config,
}: {
  row: Row;
  now: number;
  timeZone: string | undefined;
  config: OperationsConfig;
}) {
  // No time from the packs, none seen yet: the snapshot's time is no age.
  if (row.item?.startIsFallback) {
    return <span className="text-(--color-text-secondary)">unknown</span>;
  }
  if (row.stage === 'maintenance') return <>since {formatWhen(row.at, now, timeZone)}</>;
  if (row.stage === 'back') {
    return <span className={MUTED}>back {formatWhen(row.at, now, timeZone)}</span>;
  }
  // The color is the dot's; the text carries the value.
  const ms = now - row.at;
  return (
    <Badge appearance="dot" intent={ageTone(ms, config)}>
      {formatDuration(ms)}
    </Badge>
  );
}

/** A dash, which a screen reader reads as a word. */
export function Nothing({ word }: { word: string }) {
  return (
    <span className="text-(--color-text-muted)">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{word}</span>
    </span>
  );
}

/** Without a store nobody is on a row: who started a maintenance, by their name alone. */
function Starter({ row }: { row: Row }) {
  const { user } = useRole();
  const { startedBy } = row.who;
  if (startedBy === null)
    return <Nothing word={row.stage === 'maintenance' ? 'unknown' : 'none'} />;
  return (
    <span className="inline-flex items-center gap-2">
      <Avatar name={startedBy} size="xs" />
      {startedBy === user ? 'you' : startedBy}
    </span>
  );
}

function Who({ row }: { row: Row }) {
  const { holders, total, startedBy, unknown } = row.who;
  if (holders.length === 0) {
    // Someone did start a maintenance: with no name, Supervision has not said who.
    if (startedBy === null && (unknown || row.stage === 'maintenance')) {
      return <Nothing word="unknown" />;
    }
    if (startedBy === null) return <span className="text-(--color-text-muted)">nobody</span>;
    return (
      <span className="inline-flex items-center gap-2">
        <Avatar name={startedBy} size="xs" />
        started by {startedBy}
      </span>
    );
  }
  const held = holders.reduce((n, h) => n + h.count, 0);
  const names = holderNames(holders);
  return (
    <span className="inline-flex items-center gap-2">
      <AvatarGroup size="xs" max={3} avatars={holders.map((h) => ({ name: h.user }))} />
      <span className={row.stage === 'back' ? MUTED : undefined}>
        {held < total ? `${names}, on ${held} of ${total} nodes` : names}
      </span>
    </span>
  );
}

/** "25 min ago: "rebooting it"", or, with no text to show, "25 min ago: note by jdoe". */
function entryText(update: Extract<LastUpdate, { kind: 'entry' }>, now: number): string {
  const ago = `${formatDuration(now - update.at)} ago`;
  if (update.text !== null) return `${ago}: "${update.text}"`;
  const what = update.label ?? KIND_WORDS[update.entryKind] ?? update.entryKind;
  return `${ago}: ${what} by ${update.by}`;
}

function LastUpdateCell({ row, now, store }: { row: Row; now: number; store: boolean }) {
  if (row.noUpdateFor !== null) {
    return <span className={NO_UPDATE_TONE}>{noUpdateText(row.noUpdateFor)}</span>;
  }
  const update = row.lastUpdate;
  // Nothing written yet.
  if (update === null) return <Nothing word="none" />;
  switch (update.kind) {
    case 'entry':
      // Without a store, a drain alone, whose reason the row says already: who asked for it.
      if (!store) {
        return (
          <span className={`break-words ${MUTED}`}>
            {entryText({ ...update, text: null }, now)}
          </span>
        );
      }
      return <span className="break-words">{entryText(update, now)}</span>;
    case 'step':
      return (
        <>
          step {update.step} of {update.total}
          {update.text !== null && `: ${update.text}`}
        </>
      );
    case 'ready':
      return (
        <>
          {update.ready} of {update.total} ready to finish
        </>
      );
    case 'unknown':
      return <Nothing word="unknown" />;
    case 'out':
      return (
        <span className={MUTED}>
          {update.ms === null ? 'time out unknown' : `out ${formatDuration(update.ms)}`}
        </span>
      );
  }
}

/** When a row's update was written; null for a step, a count or a time out, which have none. */
const updateAt = (row: Row) => (row.lastUpdate?.kind === 'entry' ? row.lastUpdate.at : null);

/** Who the Who column names first: its sort. */
const whoName = (row: Row) => row.who.holders[0]?.user ?? row.who.startedBy ?? '';

function Action({
  row,
  canWrite,
  onTake,
  onTakeOver,
}: {
  row: Row;
  canWrite: boolean;
  onTake(hosts: string[]): void;
  onTakeOver(row: Row): void;
}) {
  if (row.action === null) return null;
  const label = ACTION_LABELS[row.action];
  // The nodes name the button among the others of the table.
  const name = `${label} ${fold(row.hosts)}`;
  if (!canWrite) {
    return (
      <OperatorButton needs="store" size="sm" variant="secondary" aria-label={name}>
        {label}
      </OperatorButton>
    );
  }
  switch (row.action) {
    case 'take':
      // The nodes nobody holds, as the board says: what it takes is what the toast names.
      return (
        <Button
          size="sm"
          variant="secondary"
          aria-label={name}
          onClick={() => onTake(freeHosts(row))}
        >
          {label}
        </Button>
      );
    case 'takeOver':
      return (
        <Button size="sm" variant="secondary" aria-label={name} onClick={() => onTakeOver(row)}>
          {label}
        </Button>
      );
    case 'finish':
      return (
        <Link href={`/hosts/${row.hosts[0]}`} aria-label={name}>
          {label}
        </Link>
      );
  }
}

/**
 * The rows, 25 a page, each column sortable; with no sort, the default order of `stagesOf`. Take
 * it hands over the nodes nobody holds, Take over… the row, for its dialog; Finish opens the host
 * page. A click, or Enter, on a row hands it to `onOpen`, for its panel; a click on its action does
 * not. `canRead` false shows no free text, `canWrite` false disables the actions; a source without a
 * store has no Action column, and names in Who whoever started a maintenance alone. With no row, the
 * empty state says why: the filters are the caller's, so `DataTable` cannot tell nothing to show
 * from everything filtered out.
 */
export function ItemsTable({
  rows,
  details,
  canWrite,
  canRead,
  onTake,
  onTakeOver,
  onOpen,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: {
  rows: Row[];
  /** The details of the nodes in maintenance. */
  details: ReadonlyMap<string, HostDetail>;
  canWrite: boolean;
  canRead: boolean;
  onTake(hosts: string[]): void;
  onTakeOver(row: Row): void;
  onOpen(row: Row): void;
  emptyTitle: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { operations: config } = useConfig();
  const { can } = useSource();
  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        key: 'stage',
        label: 'Stage',
        width: '8rem',
        render: (row) => <StageCell row={row} />,
        sortable: true,
        sortValue: (row) => STAGE_ORDER[row.stage],
      },
      {
        key: 'what',
        label: 'What',
        minWidth: SHARED_MIN,
        mobile: 'title',
        render: (row) => (
          <What
            row={row}
            old={oldDetails(row.hosts, details)}
            canRead={canRead}
            now={now}
            timeZone={timeZone}
          />
        ),
        sortable: true,
        // The public title for a viewer: a sort on the hidden one would tell it.
        sortValue: (row) => titleOf(row, canRead).toLowerCase(),
      },
      {
        key: 'nodes',
        label: 'Nodes',
        width: '9rem',
        render: (row) => <Nodes row={row} />,
        sortable: true,
        sortValue: (row) => row.hosts.length,
      },
      {
        key: 'age',
        label: 'Age',
        width: '6.5rem',
        render: (row) => <Age row={row} now={now} timeZone={timeZone} config={config} />,
        sortable: true,
        sortValue: (row) => row.at,
      },
      {
        key: 'who',
        label: 'Who',
        width: '8rem',
        render: (row) => (can.store ? <Who row={row} /> : <Starter row={row} />),
        sortable: true,
        sortValue: whoName,
      },
      {
        key: 'update',
        label: 'Last update',
        minWidth: SHARED_MIN,
        render: (row) => <LastUpdateCell row={row} now={now} store={can.store} />,
        sortable: true,
        sortValue: updateAt,
      },
    ],
    [details, canRead, now, timeZone, config, can.store]
  );
  return (
    <DataTable
      aria-label="Items"
      rows={rows}
      columns={columns}
      // The node set: a node is in one row at most. The focus finds a row by it (`rowFocus.ts`).
      rowKey={rowKeyOf}
      onRowClick={onOpen}
      // My rows have an edge; their Stage cell says it in words.
      rowIntent={(row) => (row.who.mine ? 'brand' : undefined)}
      renderRowAction={
        can.store
          ? (row) => (
              <Action row={row} canWrite={canWrite} onTake={onTake} onTakeOver={onTakeOver} />
            )
          : undefined
      }
      pageSize={PAGE_SIZE}
      density="compact"
      mobileLayout="cards"
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
    />
  );
}
