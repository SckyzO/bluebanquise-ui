import { ErrorState, Tag, type DataTableSort } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX, Wrench, type LucideIcon } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { WORST_FIRST, statesParam } from '../../app/watchList';
import { withParams } from '../../app/withParams';
import { backToOpener } from '../../components/actions/backToOpener';
import type { MenuItem } from '../../components/actions/menuItems';
import {
  NodeActionDialogs,
  type NodeActionRequest,
} from '../../components/actions/NodeActionDialogs';
import { NoDataYet } from '../../components/NoDataYet';
import { RefreshError } from '../../components/RefreshError';
import { AppTable } from '../../components/table/AppTable';
import { useWindow } from '../../components/table/widths';
import { ToggleChip } from '../../components/ToggleChip';
import { PACK_NAMES } from '../../data/actionNames';
import { countText } from '../../data/clusterSize';
import type { Host, PackId, Snapshot } from '../../data/model';
import { HOST_LIST, noDataText, waitingForHosts } from '../../data/noData';
import { fold, namesText } from '../../data/nodeset';
import {
  hasSupervision,
  leftOutText,
  SUMMARY_READS,
  type waitingForStates,
} from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';
import type { PackState } from '../../data/wire';
import { HANDS_ON, TAKES_THE_REST } from './frame';
import { GoneNote } from './GoneNote';
import { hostColumns, hostLines, type HostColumnKey } from './hostColumns';
import { useHostReasons } from './hostReasons';
import { HostSelection } from './HostSelection';
import { NodesField } from './NodesField';
import { linkText, shorten } from './nodesText';
import { shownBy } from './shownBy';

const STATE_CHIPS: Record<PackState, { label: string; icon: LucideIcon }> = {
  error: { label: 'Error', icon: CircleX },
  unknown: { label: 'Unknown', icon: CircleHelp },
  maintenance: { label: 'Maintenance', icon: Wrench },
  ok: { label: 'OK', icon: CircleCheck },
};

/** The reads whose last answer the list shows, and what each asks. */
const LIST_READS = [{ key: 'inventory', source: HOST_LIST }, ...SUMMARY_READS] as const;

/** The pack each of these columns reads. */
const COLUMN_PACKS: Partial<Record<HostColumnKey, PackId>> = {
  supervision: 'supervision',
  power: 'operation',
  slurm: 'slurm',
};

// Props of the table, the same at every render: it then leaves its rows as they are.
const NO_HOSTS: Host[] = [];
const nameOf = (h: Host) => h.name;
const pageOf = (h: Host) => `/hosts/${h.name}`;

/**
 * The state chips, the field of the node set and the table of the hosts, which sorts, searches and
 * filters, and whose bar acts on the selected ones. On a phone, which has no such field, the node
 * set of a link shows as a tag, and a sentence names those of its hosts that are not in the
 * inventory. A viewer gets no link to the host pages.
 */
export function HostsTab({
  hosts,
  shown,
  states,
  group,
  nodes,
  asked,
  narrowing,
  reads,
  waiting,
  columnKeys,
  sort,
  onSortChange,
  page,
  onPageChange,
  showAll,
  onShowAllChange,
  columnFilters,
  onColumnFiltersChange,
  selectable,
  selected,
  onSelectedChange,
  error,
  onRetry,
  notice,
}: {
  /** Every host: the chips count them all, whatever is filtered. */
  hosts: Host[];
  /** The hosts to list, or null while the members of the group are not known. */
  shown: Host[] | null;
  states: Set<PackState>;
  group: string | null;
  /** The hosts of the node set that are in the inventory, or null with no set to filter on. */
  nodes: string[] | null;
  /** Every host that the node set names, or null with no set. */
  asked: string[] | null;
  /** The state, the group and the node set of the URL, in one text: a new one lists other hosts. */
  narrowing: string;
  reads: Snapshot['reads'];
  waiting: ReturnType<typeof waitingForStates>;
  /** The columns there are: the page drops the sort and the filter of one that leaves. */
  columnKeys: readonly HostColumnKey[];
  /** The table's sort, page, "Show all" and column filters, which the page keeps while the table is away. */
  sort: DataTableSort;
  onSortChange: (sort: DataTableSort) => void;
  page: number;
  onPageChange: (page: number) => void;
  showAll: boolean;
  onShowAllChange: (showAll: boolean) => void;
  columnFilters: Record<string, Set<string>>;
  onColumnFiltersChange: (filters: Record<string, Set<string>>) => void;
  /** Whether the reader can act on hosts, and so select them. */
  selectable: boolean;
  /** The names of the selected hosts, all in the inventory, whatever the list shows. */
  selected: Set<string>;
  onSelectedChange: (selected: Set<string>) => void;
  /** Why the members of the group could not be read. */
  error: string | null;
  /** Absent when asking again could not help. */
  onRetry?: () => void;
  /** What keeps the groups from this account, said over the list. */
  notice: string | null;
}) {
  const { canRead } = useRole();
  const onPhone = useWindow().phone;
  const [params, setParams] = useSearchParams();
  const supervision = useSnapshot(hasSupervision);
  const leftOut = useSnapshot(leftOutText);
  const reasons = useHostReasons();
  const waitingHosts = waitingForHosts(reads);
  const slurmRead = reads.slurmSummary.asOf !== null;
  const noPack = waiting === 'noPack';
  const list = useRef<HTMLDivElement>(null);
  // A tag and Retry go with the press: the list, which stays through every answer, takes the focus.
  const focusList = () => list.current?.focus({ preventScroll: true });
  // So does the bar of the selection, with Clear. A box unticked by hand stays, and keeps the focus.
  const hadBar = useRef(false);
  useLayoutEffect(() => {
    if (hadBar.current && selected.size === 0 && focusIsLost()) focusList();
    hadBar.current = selected.size > 0;
  }, [selected]);

  const counts = useMemo(() => {
    const byState = { error: 0, unknown: 0, maintenance: 0, ok: 0 } satisfies Record<
      PackState,
      number
    >;
    for (const h of hosts) byState[h.fed] += 1;
    return byState;
  }, [hosts]);

  // A new reason draws the columns again, a tick of the clock does not.
  const columns = useMemo(
    () => hostColumns({ keys: columnKeys, hosts, reasons, canRead, supervision, slurmRead }),
    [columnKeys, hosts, reasons, canRead, supervision, slurmRead]
  );
  const phone = useMemo(
    () => hostLines({ keys: columnKeys, reasons, canRead, slurmRead }),
    [columnKeys, reasons, canRead, slurmRead]
  );

  const search = params.get('q') ?? '';
  const setSearch = useCallback(
    (q: string) =>
      setParams(
        (current) => withParams(current, ['q'], new URLSearchParams(q === '' ? {} : { q })),
        { replace: true }
      ),
    [setParams]
  );

  // Cosmos's keys may be numbers: these are the names that `nameOf` gives.
  const select = useCallback(
    (keys: Set<string | number>) => onSelectedChange(new Set([...keys].map(String))),
    [onSelectedChange]
  );
  // The table gives its bar the selected hosts among its own rows only: an action takes them all.
  const selectedHosts = useMemo(() => hosts.filter((h) => selected.has(h.name)), [hosts, selected]);
  const hidden = useMemo(() => {
    // While the group is read, the list has no host: it hides none.
    if (shown === null) return 0;
    const listed = shown.filter((h) => selected.has(h.name));
    return selectedHosts.length - shownBy(listed, columns, search, columnFilters).length;
  }, [shown, selected, selectedHosts, columns, search, columnFilters]);
  // The dialog of a menu item, out of the table, which an error or an unread list takes away. It
  // gives the focus back to its menu's button while there is one, else to the list.
  const [request, setRequest] = useState<NodeActionRequest | null>(null);
  const closeRequest = useCallback(() => setRequest(null), []);
  const openRequest = useCallback((item: MenuItem, opener: RefObject<HTMLElement | null>) => {
    setRequest({ item, returnFocus: backToOpener(opener, () => list.current) });
  }, []);
  const bulkActions = useCallback(
    () => <HostSelection hosts={selectedHosts} hidden={hidden} onOpen={openRequest} />,
    [selectedHosts, hidden, openRequest]
  );

  // Other rows start from the first one: the table leaves its box where it was. It gives no handle
  // on that box, which is the parent of the `<table>`. A new snapshot is no reason to move it.
  useLayoutEffect(() => {
    const box = list.current?.querySelector('table')?.parentElement;
    if (box) box.scrollTop = 0;
  }, [page, showAll, sort, search, narrowing, columnFilters]);

  const toggle = (state: PackState) => {
    const next = new Set(states);
    if (!next.delete(state)) next.add(state);
    const param = statesParam(next);
    setParams(
      (current) =>
        withParams(current, ['state'], new URLSearchParams(param === '' ? {} : { state: param })),
      {}
    );
  };

  const setNodes = (set: string) =>
    setParams(
      (current) =>
        withParams(current, ['nodes'], new URLSearchParams(set === '' ? {} : { nodes: set })),
      {}
    );

  const drop = (param: 'group' | 'nodes') => {
    setParams((current) => withParams(current, [param], new URLSearchParams()), {});
    focusList();
  };

  // The set of a link may have no host of the inventory: no pack or filter then has a say.
  const allGone = nodes !== null && nodes.length === 0;
  const linkNotice = useMemo(
    () =>
      onPhone && nodes !== null && asked !== null
        ? linkText(asked, new Set(hosts.map((h) => h.name)))
        : null,
    [onPhone, nodes, asked, hosts]
  );

  // What an empty table may still be waiting for. A state that no host is in yet: the packs waited
  // for may still put one in it. A filter on the column of a pack that has never answered.
  const unread = columnKeys
    .map((key) => (columnFilters[key]?.size ? COLUMN_PACKS[key] : undefined))
    .find((pack) => pack !== undefined && reads[`${pack}Summary`].asOf === null);
  const awaited =
    states.size > 0 && shown?.length === 0 && waiting !== null && waiting !== 'noPack'
      ? waiting
      : unread === undefined
        ? null
        : { read: reads[`${unread}Summary`], source: PACK_NAMES[unread] };

  const retry =
    onRetry &&
    (() => {
      onRetry();
      focusList();
    });

  return (
    <div className={`flex flex-col gap-4 ${HANDS_ON}`}>
      {/* From the top, as the reason under the field makes it higher than the rest, which is centered
          on the field's own height. */}
      <div className="flex flex-wrap items-center gap-2 sm:items-start">
        {!noPack && (
          <div
            role="group"
            aria-label="State"
            className="sm:min-h-ctrl-36 flex flex-wrap items-center gap-2"
          >
            {WORST_FIRST.map((state) => (
              <ToggleChip
                key={state}
                // A count while the list or a pack is waited for would read its silence as none.
                label={
                  waiting === null
                    ? `${STATE_CHIPS[state].label} (${counts[state]})`
                    : STATE_CHIPS[state].label
                }
                icon={STATE_CHIPS[state].icon}
                pressed={states.has(state)}
                onToggle={() => toggle(state)}
              />
            ))}
          </div>
        )}
        {!onPhone && <NodesField value={params.get('nodes') ?? ''} onChange={setNodes} />}
        {(group !== null || onPhone) && (
          <div className="sm:min-h-ctrl-36 contents sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            {group !== null && (
              <Tag intent="brand" onRemove={() => drop('group')}>
                Group <span className="font-mono">{group}</span>
              </Tag>
            )}
            {onPhone && nodes !== null && asked !== null && (
              <Tag onRemove={() => drop('nodes')}>
                Nodes {allGone ? shorten(namesText(asked)) : fold(nodes)}
              </Tag>
            )}
            {group !== null && shown !== null && waitingHosts === null && (
              <span className="text-sm text-(--color-text-secondary)">
                {countText(shown.length)} of {countText(hosts.length)} hosts
              </span>
            )}
          </div>
        )}
      </div>
      {/* The bar comes, changes and goes with no word to a screen reader. */}
      <p role="status" aria-label="Selected hosts" className="sr-only">
        {selectedHosts.length > 0 &&
          `${selectedHosts.length} selected${hidden > 0 ? `, ${hidden} not in this list` : ''}`}
      </p>
      {notice !== null && <p className="text-sm text-(--color-text-secondary)">{notice}</p>}
      {linkNotice !== null && <GoneNote text={linkNotice} className="text-sm" />}
      {/* The banner says that its last data shows: true of its column, not of the state. */}
      {leftOut !== null && waitingHosts === null && (
        <p className="text-sm">{`State without ${leftOut}`}</p>
      )}
      {/* What the list shows may be old. A silence is left to the banner. */}
      {LIST_READS.map(({ key, source }) => (
        <RefreshError key={key} error={readRefreshError(reads[key], source)} />
      ))}
      <div
        ref={list}
        tabIndex={-1}
        role="group"
        aria-label="Host list"
        className={`focus-visible:focus-indicator rounded-xl ${TAKES_THE_REST}`}
      >
        {waitingHosts !== null ? (
          <NoDataYet waiting={waitingHosts} />
        ) : error !== null ? (
          // Not the table's own error state: it centers it on the table's width, which can pass the window's.
          <ErrorState title="Could not read the groups" description={error} onRetry={retry} />
        ) : (
          <AppTable
            place="page"
            aria-label="Hosts"
            // A row that takes the focus stops under the column names: their height, and what the
            // row has over its link, in Comfortable.
            className="lg:min-h-0 lg:[&_:has(>table)]:scroll-pt-18"
            data-shortcut-filter=""
            rows={shown ?? NO_HOSTS}
            columns={columns}
            phone={phone}
            rowKey={nameOf}
            rowHref={canRead ? pageOf : undefined}
            searchValue={search}
            onSearchChange={setSearch}
            sort={sort}
            onSortChange={onSortChange}
            page={page}
            onPageChange={onPageChange}
            showAll={showAll}
            onShowAllChange={onShowAllChange}
            filters={columnFilters}
            onFiltersChange={onColumnFiltersChange}
            selectable={selectable}
            selection={selected}
            onSelectionChange={select}
            bulkActions={bulkActions}
            loading={shown === null}
            emptyTitle={
              allGone
                ? 'None of these hosts is in the inventory'
                : awaited === null
                  ? 'No host matches these filters'
                  : 'No data yet'
            }
            emptyDescription={
              allGone
                ? 'Clear the node set to see other hosts.'
                : awaited === null
                  ? `Clear the search, ${group === null ? '' : 'the group, '}the node set${noPack ? '' : ', the state chips'} or the column filters to see more.`
                  : noDataText(awaited)
            }
          />
        )}
      </div>
      {/* From this page an action comes from no alert and claims nothing: its reason starts empty. */}
      <NodeActionDialogs request={request} context={null} prefill="" onClose={closeRequest} />
    </div>
  );
}
