// The nodes that the reader is on, and the racks with a node not OK: a card each, and one with both.
import { EmptyState, Link } from '@sckyzo/cosmos-react';
import { CircleCheck, Hourglass } from 'lucide-react';
import { useId, useMemo, type CSSProperties, type ReactNode } from 'react';
import { useRole } from '../../../app/role';
import { useTimeZone } from '../../../app/time';
import { NoDataYet } from '../../../components/NoDataYet';
import { Panel } from '../../../components/Panel';
import { Cut } from '../../../components/table/cells';
import { isLongSet, listOf } from '../../../components/table/pageOf';
import { WIDGET_INFO } from '../../../components/widgetLines';
import { formatDuration } from '../../../data/age';
import { countText } from '../../../data/clusterSize';
import type { Snapshot } from '../../../data/model';
import { fold } from '../../../data/nodeset';
import { noDataText, waitingForStore } from '../../../data/noData';
import { waitingForStates } from '../../../data/packs';
import { selectSnapshot, useSnapshot } from '../../../data/source';
import { RackBar } from '../../hosts/RackBar';
import { rackRows, type RackRow } from '../../hosts/rackRows';
import { ChipBadge } from '../../operations/itemCells';
import { ageOf } from '../../operations/itemText';
import { missingTitle } from '../../operations/missing';
import { nodeCount } from '../../operations/planned';
import { rowKeyOf } from '../../operations/rowFocus';
import { titleOf } from '../../operations/rows';
import { CARD_SET_MAX, isNotRead, type Row } from '../../operations/stages';
import { useMaintenanceDetails, type NowData } from '../../operations/useOperations';
import { hrefOf } from '../needs';
import { useNowData } from '../nowData';

const selectNow = (s: Snapshot) => s.now;
const selectHosts = (s: Snapshot) => s.hosts;

const MY_NODES = WIDGET_INFO.mine.title;
const RACKS_HREF = '/hosts?tab=racks';

/** A list bears the title of its card, or the one right above it. */
type ListLabel = { 'aria-label': string } | { 'aria-labelledby': string };

const AllOf = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href}>
    {children} <span aria-hidden="true">→</span>
  </Link>
);

const More = ({ href, children }: { href: string; children: ReactNode }) => (
  <p className="mt-2.5">
    <Link href={href} className="text-xs">
      {children}
    </Link>
  </p>
);

/** As wide as the longest of these names: 0.5rem is a mono character of their size. */
const nameColumn = (names: readonly string[], least: number) =>
  ({
    '--name': `${Math.max(least, ...names.map((name) => name.length * 0.5))}rem`,
  }) as CSSProperties;

// ─── My nodes ───

/** "c[211-212]", or "19 nodes" when the set is too long for the card. */
function nodesOf({ hosts }: Row): string {
  const set = fold(hosts);
  return isLongSet(hosts, set, CARD_SET_MAX) ? nodeCount(hosts.length) : set;
}

/** "7 h", or "1 of 2 ready" for a maintenance that is read; null when nobody knows. */
function factOf(row: Row, details: NowData['details'], now: number): string | null {
  const isRead = row.hosts.every((name) => {
    const detail = details.get(name);
    return detail !== undefined && !isNotRead(detail);
  });
  if (row.stage === 'maintenance' && isRead) return `${row.ready} of ${row.hosts.length} ready`;
  const age = ageOf(row, now);
  return age === null ? null : formatDuration(age);
}

/** Reads these nodes in maintenance. One string: the same ones are not asked for again. */
function useReadOf(names: string) {
  const watching = useMemo(
    () => ({ watch: names === '' ? false : new Set(names.split(' ')) }),
    [names]
  );
  useMaintenanceDetails(watching);
}

/** The rows of Now that are the reader's. Their maintenances are read for as long as this shows. */
function MyNodes({ max, label }: { max: number; label: ListLabel }) {
  const { canRead } = useRole();
  const timeZone = useTimeZone();
  const now = useSnapshot(selectNow);
  const board = useSnapshot(selectSnapshot).reads;
  const { stages, details, waiting: awaited } = useNowData();
  const mine = stages.rows.filter((row) => row.who.mine);
  const held = mine.filter((row) => row.stage === 'maintenance').flatMap((row) => row.hosts);
  useReadOf(held.join(' '));

  if (mine.length === 0) {
    const store = waitingForStore(board);
    const waiting = store !== null ? { ...store, since: null } : (awaited.taken ?? null);
    return waiting === null ? (
      <EmptyState compact icon={CircleCheck} title="You are on no node" />
    ) : (
      <EmptyState
        compact
        icon={Hourglass}
        title={missingTitle(waiting, now, timeZone)}
        description={waiting.since === null ? noDataText(waiting) : undefined}
      />
    );
  }
  const shown = mine.slice(0, max);
  return (
    <>
      <ul
        {...label}
        className="flex flex-col gap-2.5 text-sm"
        style={nameColumn(shown.map(nodesOf), 6.5)}
      >
        {shown.map((row) => (
          // On a phone, what it has goes under its name.
          <li
            key={rowKeyOf(row)}
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:flex-nowrap"
          >
            <Link
              href={hrefOf(row, details)}
              className="w-(--name) shrink-0 truncate font-mono text-[13px]"
            >
              {nodesOf(row)}
            </Link>
            <span className="order-last flex min-w-0 basis-full items-center gap-2.5 sm:order-none sm:flex-1 sm:basis-auto">
              {row.item !== null && <ChipBadge chip={row.item.chip} />}
              <Cut text={titleOf(row, canRead)} className="min-w-0 flex-1" />
            </span>
            <span className="ml-auto shrink-0 text-xs text-(--color-text-secondary) tabular-nums">
              {factOf(row, details, now)}
            </span>
          </li>
        ))}
      </ul>
      {mine.length > max && (
        <More href="/operations">{countText(mine.length - max)} more in Operations</More>
      )}
    </>
  );
}

// ─── The racks ───

/** The racks with a node not OK: the most nodes in error first, then the largest share not OK. */
function useRacks() {
  const hosts = useSnapshot(selectHosts);
  const waiting = waitingForStates(useSnapshot(selectSnapshot));
  const racks = useMemo(
    () =>
      rackRows(hosts)
        .filter((rack) => rack.notOk > 0)
        .sort((a, b) => (b.counts.error ?? 0) - (a.counts.error ?? 0)),
    [hosts]
  );
  return { racks: waiting === null ? racks : [], waiting };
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
  racks: { racks, waiting },
  max,
  label,
}: {
  racks: Racks;
  max: number;
  label: ListLabel;
}) {
  // A site with no pack is not offered this card.
  if (waiting !== null && waiting !== 'noPack') return <NoDataYet waiting={waiting} />;
  if (racks.length === 0) return <EmptyState compact icon={CircleCheck} title="Every rack is OK" />;
  const shown = racks.slice(0, max);
  return (
    <>
      <ul
        {...label}
        className="flex flex-col gap-2.5 text-sm"
        style={nameColumn(
          shown.map((r) => r.rack),
          3.5
        )}
      >
        {shown.map((rack) => (
          <li
            key={rack.rack}
            className="grid grid-cols-[min(var(--name),40%)_minmax(0,1fr)_auto] items-center gap-3"
          >
            <Link
              href={listOf(fold(rack.hosts)) ?? RACKS_HREF}
              className="truncate font-mono text-[13px]"
            >
              {rack.rack}
            </Link>
            <RackBar okLast counts={rack.counts} />
            <span className="text-xs text-(--color-text-secondary) tabular-nums">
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
