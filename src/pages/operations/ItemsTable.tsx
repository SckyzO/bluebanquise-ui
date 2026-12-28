// Now's table: one row per item, part of one, or return; its stage, its nodes, its age, what it is,
// who is on it, its last update, and the action it offers. A click, or Enter, on a row opens its
// panel. A viewer reads no free text (types.ts): the public titles, and who, when and the kind of an
// update. A row is keyed by its node set, never by its cause, which carries reasons.
import { Avatar, AvatarGroup, Badge, Button, type ColumnDef } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { OperatorButton } from '../../components/OperatorButton';
import { RefreshError } from '../../components/RefreshError';
import { SeverityBadge } from '../../components/SeverityBadge';
import { AppTable } from '../../components/table/AppTable';
import { Cut, Duration, Moment, NodeSet, Nothing } from '../../components/table/cells';
import { useWindow } from '../../components/table/widths';
import { useConfig, type OperationsConfig } from '../../config';
import { formatDuration } from '../../data/age';
import type { HostDetail, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { NO_UPDATE_TONE, ageTone, noUpdateText } from './age';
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
// 8 + 9 + 6.5 + 8 rem, 2 × 10 rem and the 96 px action column: 920 px. From 1600 px, Nodes has 12.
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

/** What else is wrong, and until when it is silenced: each other signal by its name, never its reason. */
function factsOf(row: Row, now: number, timeZone: string | undefined): string {
  const also = wholeItem(row)?.also ?? [];
  const silencedUntil = row.item?.silencedUntil ?? null;
  return [
    also.length > 0 ? `Also: ${also.map((a) => `${a.label} (${a.count})`).join(', ')}` : null,
    silencedUntil !== null ? `Silenced until ${formatWhen(silencedUntil, now, timeZone)}` : null,
  ]
    .filter((fact) => fact !== null)
    .join(' · ');
}

function NewBadge() {
  return (
    <span className="shrink-0">
      <Badge size="sm" intent="brand">
        New
      </Badge>
    </span>
  );
}

/** `facts` is null in a window with no room for them on the line of the title: the panel has them. */
function What({ row, facts, canRead }: { row: Row; facts: string | null; canRead: boolean }) {
  const { item } = row;
  const title = titleOf(row, canRead);
  // A return recedes: it is done.
  const look = `min-w-0 font-medium ${row.stage === 'back' ? MUTED : ''}`;
  if (facts !== null) {
    return (
      <span className="flex min-w-0 items-center gap-2">
        {item !== null && <ChipBadge chip={item.chip} />}
        <Cut text={title} className={look} />
        {row.isNew && <NewBadge />}
        {facts !== '' && (
          // Gives up its room before the title does.
          <Cut
            text={facts}
            className="min-w-0 shrink-[9999] text-xs text-(--color-text-secondary)"
          />
        )}
      </span>
    );
  }
  // The chip and the title on one line where they fit; past that, the title goes under the chip
  // whole, never squeezed beside it into a column of syllables.
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {item !== null && <ChipBadge chip={item.chip} />}
      <span className={`${look} wrap-anywhere`}>{title}</span>
      {row.isNew && <NewBadge />}
    </span>
  );
}

/** "(32, r05)": the count of a set, then the racks that name the item; empty for one node. */
function countOf(row: Row): string {
  const whole = wholeItem(row);
  const racks = whole?.racks ?? [];
  const outside = whole?.outside ?? 0;
  const parts = [
    row.hosts.length > 1 ? String(row.hosts.length) : null,
    racks.length > 0 ? racks.join(', ') + (outside > 0 ? ` + ${nodeCount(outside)}` : '') : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? `(${parts.join(', ')})` : '';
}

/** "c[129-160] (32, r05)", on one line when `oneLine`, or the count under the set. */
function Nodes({ row, oneLine }: { row: Row; oneLine: boolean }) {
  const count = countOf(row);
  return (
    <span
      className={`flex min-w-0 gap-x-1.5 ${oneLine ? '' : 'flex-wrap'} ${row.stage === 'back' ? MUTED : ''}`}
    >
      <NodeSet hosts={row.hosts} />
      {count !== '' && (
        <>
          {' '}
          <Cut text={count} className="min-w-0" />
        </>
      )}
    </span>
  );
}

/**
 * How long the row has been at it: since the issue or the maintenance started, or, for a return, the
 * time its nodes were out. Null when nobody knows: the snapshot's time, which stands for a start
 * neither the packs nor the store have, is no age.
 */
function ageOf(row: Row, now: number): number | null {
  if (row.item?.startIsFallback) return null;
  if (row.stage === 'back') return row.lastUpdate?.kind === 'out' ? row.lastUpdate.ms : null;
  return now - row.at;
}

const AGE_DOT = { success: 'bg-green-500', warning: 'bg-amber-500', danger: 'bg-red-500' };

/** The color is the dot's; the text carries the value. */
function LateAge({ ms, config }: { ms: number; config: OperationsConfig }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={`size-1.5 shrink-0 rounded-full ${AGE_DOT[ageTone(ms, config)]}`}
      />
      <span>{formatDuration(ms)}</span>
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
  const ms = ageOf(row, now);
  if (ms === null) return <Duration ms={null} />;
  switch (row.stage) {
    case 'maintenance':
      return <span title={`since ${formatWhen(row.at, now, timeZone)}`}>{formatDuration(ms)}</span>;
    case 'back':
      return <span className={MUTED}>{formatDuration(ms)}</span>;
    default:
      return <LateAge ms={ms} config={config} />;
  }
}

/** Who a row names, in words; null when nobody says. */
function whoText(row: Row, store: boolean, reader: string): string | null {
  const { holders, total, startedBy, unknown } = row.who;
  // Without a store nobody is on a row: who started a maintenance, by their name alone.
  if (!store) return startedBy === reader ? 'you' : startedBy;
  if (holders.length > 0) {
    const held = holders.reduce((n, h) => n + h.count, 0);
    const names = holderNames(holders);
    return held < total ? `${names}, on ${held} of ${total} nodes` : names;
  }
  if (startedBy !== null) return `started by ${startedBy}`;
  // Someone did start a maintenance: with no name, Supervision has not said who.
  return unknown || row.stage === 'maintenance' ? null : 'nobody';
}

function Who({ row, store }: { row: Row; store: boolean }) {
  const { user } = useRole();
  const text = whoText(row, store, user);
  if (text === null) {
    return <Nothing word={store || row.stage === 'maintenance' ? 'unknown' : 'none'} />;
  }
  const { holders, startedBy } = row.who;
  const people = holders.length > 0 ? holders.map((h) => h.user) : startedBy ? [startedBy] : [];
  if (people.length === 0) return <span className="text-(--color-text-muted)">{text}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      {/* The names say who: the avatars are for the eye. */}
      <span aria-hidden="true" className="-my-1 inline-flex shrink-0">
        {people.length === 1 ? (
          <Avatar name={people[0]!} size="xs" />
        ) : (
          <AvatarGroup size="xs" max={3} avatars={people.map((name) => ({ name }))} />
        )}
      </span>
      <span className={row.stage === 'back' ? MUTED : undefined}>{text}</span>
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
    return <Cut text={noUpdateText(row.noUpdateFor)} className={NO_UPDATE_TONE} />;
  }
  const update = row.lastUpdate;
  // Nothing written yet.
  if (update === null) return <Nothing word="none" />;
  switch (update.kind) {
    case 'entry':
      // Without a store, a drain alone, whose reason the row says already: who asked for it.
      return store ? (
        <Cut text={entryText(update, now)} />
      ) : (
        <Cut text={entryText({ ...update, text: null }, now)} className={MUTED} />
      );
    case 'step': {
      const step = `step ${update.step} of ${update.total}`;
      return <Cut text={update.text === null ? step : `${step}: ${update.text}`} />;
    }
    case 'ready':
      return <Cut text={`${update.ready} of ${update.total} ready to finish`} />;
    case 'unknown':
      return <Nothing word="unknown" />;
    case 'out':
      return (
        <span className={MUTED}>
          back <Moment at={row.at} now={now} />
        </span>
      );
  }
}

/** The time a row's Last update shows; null for a step or a count, which have none. */
function updateAt(row: Row): number | null {
  if (row.lastUpdate?.kind === 'out') return row.at;
  return row.lastUpdate?.kind === 'entry' ? row.lastUpdate.at : null;
}

/** The look of a small secondary `Button`, for a link: Cosmos has none. */
const LINK_BUTTON =
  'focus-visible:focus-indicator h-ctrl-28 inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white px-2 text-xs font-medium whitespace-nowrap text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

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
      <OperatorButton
        needs="store"
        size="xs"
        variant="secondary"
        className="-my-1"
        aria-label={name}
      >
        {label}
      </OperatorButton>
    );
  }
  switch (row.action) {
    case 'take':
      // The nodes nobody holds, as the board says: what it takes is what the toast names.
      return (
        <Button
          size="xs"
          variant="secondary"
          className="-my-1"
          aria-label={name}
          onClick={() => onTake(freeHosts(row))}
        >
          {label}
        </Button>
      );
    case 'takeOver':
      return (
        <Button
          size="xs"
          variant="secondary"
          className="-my-1"
          aria-label={name}
          onClick={() => onTakeOver(row)}
        >
          {label}
        </Button>
      );
    case 'finish':
      return (
        <Link to={`/hosts/${row.hosts[0]}`} aria-label={name} className={`-my-1 ${LINK_BUTTON}`}>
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
  const { user } = useRole();
  const { wide } = useWindow();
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
        key: 'nodes',
        label: 'Nodes',
        width: wide ? '12rem' : '9rem',
        render: (row) => <Nodes row={row} oneLine={wide} />,
        sortable: true,
        sortValue: (row) => row.hosts.length,
      },
      {
        key: 'age',
        label: 'Age',
        width: '6.5rem',
        align: 'end',
        render: (row) => <Age row={row} now={now} timeZone={timeZone} config={config} />,
        sortable: true,
        sortValue: (row) => ageOf(row, now),
      },
      {
        key: 'what',
        label: 'What',
        minWidth: SHARED_MIN,
        render: (row) => (
          <>
            <What row={row} facts={wide ? factsOf(row, now, timeZone) : null} canRead={canRead} />
            <RefreshError error={oldDetails(row.hosts, details)} />
          </>
        ),
        sortable: true,
        // The public title for a viewer: a sort on the hidden one would tell it.
        sortValue: (row) => titleOf(row, canRead).toLowerCase(),
      },
      {
        key: 'who',
        label: 'Who',
        width: '8rem',
        render: (row) => <Who row={row} store={can.store} />,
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
    [details, canRead, now, timeZone, config, can.store, wide]
  );
  const phone = useCallback(
    (row: Row) => {
      const ms = ageOf(row, now);
      const [stage, nodes] = [STAGE_LABELS[row.stage], fold(row.hosts)];
      const count = countOf(row);
      const who = whoText(row, can.store, user);
      const age = ms === null ? 'age unknown' : formatDuration(ms);
      const late = ms !== null && (row.stage === 'detected' || row.stage === 'taken');
      const end = who === null ? '' : ` · ${who}`;
      return {
        first: (
          <span className="flex items-center gap-2">
            {row.item !== null && <ChipBadge chip={row.item.chip} />}
            <Cut
              text={titleOf(row, canRead)}
              className={`min-w-0 font-medium ${row.stage === 'back' ? MUTED : ''}`}
            />
            {row.isNew && <NewBadge />}
          </span>
        ),
        // The card opens the panel, which links to the nodes.
        second: (
          <span title={`${stage} · ${nodes}${count && ` ${count}`} · ${age}${end}`}>
            {stage}
            {row.who.mine && <span className="sr-only">, yours</span>} ·{' '}
            <span className="font-mono">{nodes}</span>
            {count && ` ${count}`} · {late ? <LateAge ms={ms} config={config} /> : age}
            {end}
          </span>
        ),
        below: <RefreshError error={oldDetails(row.hosts, details)} />,
      };
    },
    [details, canRead, now, config, can.store, user]
  );
  return (
    <AppTable
      place="page"
      aria-label="Items"
      rows={rows}
      columns={columns}
      phone={phone}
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
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
    />
  );
}
