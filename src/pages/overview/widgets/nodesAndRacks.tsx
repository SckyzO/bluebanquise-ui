// The nodes that the reader is on, and the racks with a node not OK: a card each, and one with both.
import { EmptyState, Link } from '@sckyzo/cosmos-react';
import { CircleCheck, Hourglass } from 'lucide-react';
import { useId, useMemo, type CSSProperties, type ReactNode } from 'react';
import { useRole } from '../../../app/role';
import { useTimeZone } from '../../../app/time';
import { NoDataYet } from '../../../components/NoDataYet';
import { Panel } from '../../../components/Panel';
import { Cut, Nothing } from '../../../components/table/cells';
import { isLongSet, listOf } from '../../../components/table/pageOf';
import { WIDGET_INFO } from '../../../components/widgetLines';
import { formatDuration } from '../../../data/age';
import { countText } from '../../../data/clusterSize';
import type { Snapshot } from '../../../data/model';
import type { Chip } from '../../../data/signals';
import { fold } from '../../../data/nodeset';
import { noDataText, STORE_NAME, waitingForStore } from '../../../data/noData';
import { leftOutPacks, leftOutText, waitingForStates } from '../../../data/packs';
import { selectSnapshot, useSnapshot } from '../../../data/source';
import { RackBar } from '../../hosts/RackBar';
import { rackRows, type RackRow } from '../../hosts/rackRows';
import { ChipBadge } from '../../operations/itemCells';
import { ageOf } from '../../operations/itemText';
import { missingTitle, noFreshDataSince } from '../../operations/missing';
import { nodeCount } from '../../operations/planned';
import { rowKeyOf } from '../../operations/rowFocus';
import { freeHosts, titleOf } from '../../operations/rows';
import { CARD_SET_MAX, isNotRead, type Row } from '../../operations/stages';
import { NOW_SOURCE_NAMES, useMaintenanceDetails } from '../../operations/useOperations';
import { hrefOf, isUnread } from '../needs';
import { useNowData } from '../nowData';
import { AllOf, More } from './links';

const selectNow = (s: Snapshot) => s.now;
const selectHosts = (s: Snapshot) => s.hosts;

const MY_NODES = WIDGET_INFO.mine.title;
const RACKS_HREF = '/hosts?tab=racks';

/** A list bears the title of its card, or the one right above it. */
type ListLabel = { 'aria-label': string } | { 'aria-labelledby': string };

/** As wide as the longest of these names: 0.5rem is a mono character of their size. */
const nameColumn = (names: readonly string[], least: number) =>
  ({
    '--name': `${Math.max(least, ...names.map((name) => name.length * 0.5))}rem`,
  }) as CSSProperties;

// ─── My nodes ───

/** Under a list, why it may be old or lack a line. */
const Notes = ({ notes }: { notes: readonly string[] }) =>
  notes.length > 0 && (
    <div className="mt-2.5 text-xs text-(--color-text-secondary)">
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  );

/** A line of the card: its nodes, where they lead, what they have and since when. */
interface Line {
  key: string;
  /** "c[211-212]", or "19 nodes" when the set is too long for the card. */
  nodes: string;
  href: string;
  chip: ReactNode;
  what: string;
  /** "7 h", or "1 of 2 ready"; null when nobody knows. */
  fact: string | null;
}

function nodesOf(hosts: string[]): string {
  const set = fold(hosts);
  return isLongSet(hosts, set, CARD_SET_MAX) ? nodeCount(hosts.length) : set;
}

/**
 * The nodes of a row that the reader took, and those of a maintenance they started that nobody took,
 * which only the board can say.
 */
function nodesOfMine(row: Row, me: string): string[] {
  const held = row.who.holders.find(({ user }) => user === me)?.hosts ?? [];
  const isStarted =
    !row.who.unknown && row.stage === 'maintenance' && row.item?.maintenance?.by === me;
  return isStarted ? [...held, ...freeHosts(row)] : held;
}

/** Whether a node of the row that nobody took may be the reader's: who started it is not known. */
const isOfNobody = (row: Row): boolean =>
  row.stage === 'maintenance' && !row.item?.maintenance?.by && freeHosts(row).length > 0;

/** The state and the time of the reader's nodes, when others have the same issue: not the row's. */
function partOf({ item }: Row, hosts: string[]): { chip: Chip; since: number | null } | null {
  const signals = hosts.flatMap((name) => item?.signals.get(name) ?? []);
  if (signals.length === 0) return null;
  const times = signals.flatMap(({ since }) => since ?? []);
  return {
    chip: signals.reduce((worst, s) => (s.rank < worst.rank ? s : worst)).chip,
    since: times.length === 0 ? null : Math.min(...times),
  };
}

function useMine() {
  const { canRead, user: me } = useRole();
  const now = useSnapshot(selectNow);
  const { stages, details, board } = useNowData();
  // All of them, as Now does: only the detail of a maintenance says who started it.
  useMaintenanceDetails();
  const rows = stages.rows
    .filter((row) => row.stage !== 'back')
    .map((row) => ({ row, hosts: nodesOfMine(row, me) }))
    .filter(({ hosts }) => hosts.length > 0);

  // A node not read may be of any maintenance: no count is sure before all are.
  const areRead = !stages.rows.some((row) => isUnread(row, details));
  /** "1 of 2 ready", of a whole maintenance; its age in the place of a count that is not sure. */
  const factOf = (row: Row, hosts: string[]): string | null => {
    const isSure = hosts.every((name) => {
      const detail = details.get(name);
      return detail !== undefined && !isNotRead(detail);
    });
    if (row.stage === 'maintenance' && areRead && isSure && hosts.length === row.hosts.length) {
      if (hosts.length > 1) return `${row.ready} of ${hosts.length} ready`;
      if (row.ready === 1) return 'ready';
    }
    const age = isUnread(row, details) ? null : ageOf(row, now);
    return age === null ? null : formatDuration(age);
  };
  const lineOf = ({ row, hosts }: (typeof rows)[number]): Line => {
    const isPart = row.stage !== 'maintenance' && hosts.length < row.hosts.length;
    const part = isPart ? partOf(row, hosts) : null;
    const chip = part?.chip ?? row.item?.chip;
    return {
      key: rowKeyOf({ hosts }),
      nodes: nodesOf(hosts),
      href: hrefOf(row, details),
      chip: chip && <ChipBadge chip={chip} />,
      what: titleOf(row, canRead),
      fact:
        part === null
          ? factOf(row, hosts)
          : part.since === null
            ? null
            : formatDuration(now - part.since),
    };
  };

  // A claim lives longer than its row, and a node in an unknown state has none.
  const listed = new Set(rows.flatMap(({ hosts }) => hosts));
  const others = [...board.claimByHost].filter(([name, { by }]) => by === me && !listed.has(name));
  const names = others.map(([name]) => name);
  const unlisted: Line | null =
    names.length === 0
      ? null
      : {
          key: 'unlisted',
          nodes: nodesOf(names),
          href: listOf(fold(names)) ?? '/hosts',
          chip: null,
          what: 'Taken, not in Operations now',
          fact: formatDuration(now - Math.min(...others.map(([, { since }]) => since))),
        };
  return { rows, lineOf, unlisted, isPartial: stages.rows.some(isOfNobody) };
}

const PARTIAL = 'Who started some of the maintenances is not known.';

/** Its maintenances are read for as long as this shows. */
function MyNodes({ max, label }: { max: number; label: ListLabel }) {
  const timeZone = useTimeZone();
  const { user } = useRole();
  const now = useSnapshot(selectNow);
  const { reads } = useSnapshot(selectSnapshot);
  const { waiting, board } = useNowData();
  const { rows, lineOf, unlisted, isPartial } = useMine();

  const store =
    waitingForStore(reads) ??
    // After another login, until the store has answered it.
    (board.me.user === user ? null : { read: reads.board, source: STORE_NAME });
  if (rows.length === 0 && unlisted === null) {
    // The claims alone say whose the nodes are, but for a maintenance that nobody took.
    const missing = store === null ? (waiting.maintenance ?? null) : { ...store, since: null };
    if (missing !== null) {
      return (
        <EmptyState
          compact
          icon={Hourglass}
          title={missingTitle(missing, now, timeZone)}
          description={missing.since === null ? noDataText(missing) : undefined}
        />
      );
    }
    return isPartial ? (
      <EmptyState compact icon={Hourglass} title="You took no node" description={PARTIAL} />
    ) : (
      <EmptyState compact icon={CircleCheck} title="You are on no node" />
    );
  }
  const shown = rows.slice(0, unlisted === null ? max : max - 1);
  const lines = [...shown.map(lineOf), ...(unlisted === null ? [] : [unlisted])];
  const left = rows.length - shown.length;
  // What makes a line old, or keeps one out.
  const sources = [waiting.maintenance, waiting.taken].filter((m) => m != null);
  const notes = new Set(sources.map((missing) => `${missingTitle(missing, now, timeZone)}.`));
  if (isPartial) notes.add(PARTIAL);
  return (
    <>
      <ul
        {...label}
        className="flex flex-col gap-2.5 text-sm"
        style={nameColumn(
          lines.map(({ nodes }) => nodes),
          6.5
        )}
      >
        {lines.map(({ key, nodes, href, chip, what, fact }) => (
          // On a phone, what it has goes under its name.
          <li key={key} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:flex-nowrap">
            <Link
              href={href}
              className="w-(--name) max-w-[60%] shrink-0 truncate font-mono text-[13px]"
            >
              {nodes}
            </Link>
            <span className="order-last flex min-w-0 basis-full items-center gap-2.5 sm:order-none sm:flex-1 sm:basis-auto">
              {chip}
              <Cut text={what} className="min-w-0 flex-1" />
            </span>
            <span className="ml-auto shrink-0 text-xs text-(--color-text-secondary) tabular-nums">
              {fact ?? <Nothing word="unknown" />}
            </span>
          </li>
        ))}
      </ul>
      {left > 0 && <More href="/operations">{countText(left)} more in Operations</More>}
      <Notes notes={[...notes]} />
    </>
  );
}

// ─── The racks ───

/** The racks with a node not OK: the most nodes in error first, then the largest share not OK. */
function useRacks() {
  const hosts = useSnapshot(selectHosts);
  const snapshot = useSnapshot(selectSnapshot);
  const waiting = waitingForStates(snapshot);
  const { stale } = useNowData();
  const timeZone = useTimeZone();
  const racks = useMemo(
    () =>
      rackRows(hosts)
        .filter((rack) => rack.notOk > 0)
        .sort((a, b) => (b.counts.error ?? 0) - (a.counts.error ?? 0)),
    [hosts]
  );
  // Without which packs the states are given, then the packs that have nothing new, or gave nothing.
  const leftOut = leftOutText(snapshot);
  const names = leftOutPacks(snapshot);
  const notes = [
    ...(leftOut === null ? [] : [`State without ${leftOut}`]),
    ...stale.flatMap(({ pack, since }) => {
      const source = NOW_SOURCE_NAMES[pack];
      if (pack === 'alertmanager' || names.includes(source)) return [];
      return since === null
        ? `No data yet from ${source}.`
        : `${noFreshDataSince(source, since, snapshot.now, timeZone)}.`;
    }),
  ];
  return {
    racks: waiting === null ? racks : [],
    waiting,
    notes: waiting === null ? notes : [],
  };
}
type Racks = ReturnType<typeof useRacks>;

/** "8 racks have a node not OK"; null with none. */
const countOfRacks = ({ racks: { length } }: Racks): string | null =>
  length === 0
    ? null
    : `${countText(length)} ${length === 1 ? 'rack has' : 'racks have'} a node not OK`;

/** "2 errors, 1 maint. of 32" */
function statesOf({ counts, hosts }: RackRow): string {
  const { error = 0, maintenance = 0, unknown = 0 } = counts;
  const parts = [
    error > 0 && `${countText(error)} ${error === 1 ? 'error' : 'errors'}`,
    maintenance > 0 && `${countText(maintenance)} maint.`,
    unknown > 0 && `${countText(unknown)} unknown`,
  ];
  return `${parts.filter(Boolean).join(', ')} of ${countText(hosts.length)}`;
}

function RackList({
  racks: { racks, waiting, notes },
  max,
  label,
}: {
  racks: Racks;
  max: number;
  label: ListLabel;
}) {
  // A site with no pack is not offered this card.
  if (waiting !== null && waiting !== 'noPack') return <NoDataYet waiting={waiting} />;
  if (racks.length === 0) {
    return notes.length === 0 ? (
      <EmptyState compact icon={CircleCheck} title="Every rack is OK" />
    ) : (
      <>
        <EmptyState compact icon={Hourglass} title="No rack to look at" />
        <Notes notes={notes} />
      </>
    );
  }
  const shown = racks.slice(0, max);
  return (
    <>
      {/* One grid for all the racks: every bar ends where the longest text starts. Where
          there is no room, that text wraps before the bars get too short to read. */}
      <ul
        {...label}
        className="grid grid-cols-[min(var(--name),40%)_minmax(3rem,1fr)_auto] gap-x-3 gap-y-2.5 text-sm"
        style={nameColumn(
          shown.map((r) => r.rack),
          3.5
        )}
      >
        {shown.map((rack) => (
          <li key={rack.rack} className="col-span-full grid grid-cols-subgrid items-center">
            <Link
              href={listOf(fold(rack.hosts)) ?? RACKS_HREF}
              className="truncate font-mono text-[13px]"
            >
              {rack.rack}
            </Link>
            <RackBar okLast counts={rack.counts} />
            <span className="text-right text-xs text-(--color-text-secondary) tabular-nums">
              {statesOf(rack)}
            </span>
          </li>
        ))}
      </ul>
      {racks.length > max && (
        <More href={RACKS_HREF}>
          {countText(racks.length - max)} more {racks.length - max === 1 ? 'rack' : 'racks'}
        </More>
      )}
      <Notes notes={notes} />
    </>
  );
}

// ─── The cards ───
export function MyNodesCard() {
  return (
    <Panel
      fill
      title={MY_NODES}
      sub="Those you took, or have in maintenance"
      action={<AllOf href="/operations">Operations</AllOf>}
    >
      <MyNodes max={5} label={{ 'aria-label': MY_NODES }} />
    </Panel>
  );
}

export function RacksCard() {
  const racks = useRacks();
  return (
    <Panel
      fill
      title={WIDGET_INFO.racks.title}
      sub={countOfRacks(racks) ?? 'By their nodes not OK'}
      action={<AllOf href={RACKS_HREF}>Racks</AllOf>}
    >
      <RackList racks={racks} max={5} label={{ 'aria-label': WIDGET_INFO.racks.title }} />
    </Panel>
  );
}

/** The two in one place, with fewer rows of each. */
export function MyNodesAndRacksCard() {
  const racks = useRacks();
  const id = useId();
  const heading = 'mb-2 text-xs font-medium text-(--color-text-secondary)';
  return (
    <Panel
      fill
      title={WIDGET_INFO['mine-racks'].title}
      action={<AllOf href={RACKS_HREF}>Racks</AllOf>}
    >
      <h3 id={`${id}-nodes`} className={heading}>
        {MY_NODES}
      </h3>
      <MyNodes max={2} label={{ 'aria-labelledby': `${id}-nodes` }} />
      <h3 id={`${id}-racks`} className={`mt-4 ${heading}`}>
        {countOfRacks(racks) ?? 'Racks'}
      </h3>
      <RackList racks={racks} max={3} label={{ 'aria-labelledby': `${id}-racks` }} />
    </Panel>
  );
}
