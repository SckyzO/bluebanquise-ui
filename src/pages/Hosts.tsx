import { PageHeader, Tabs, type DataTableSort } from '@sckyzo/cosmos-react';
import { useCallback, useId, useMemo, useState } from 'react';
import { useNavigationType, useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { withParams } from '../app/withParams';
import { AddProbeButton } from '../components/probes/AddProbeButton';
import { useProbeGroups } from '../components/probes/useProbeGroups';
import { SavedFilters } from '../components/SavedFilters';
import { useWindow } from '../components/table/widths';
import { countText } from '../data/clusterSize';
import type { Snapshot } from '../data/model';
import { noDataText, refusalText } from '../data/noData';
import { hasOperation, hasSlurm, hasSupervision, waitingForStates } from '../data/packs';
import { useSnapshot } from '../data/source';
import { HANDS_ON } from './hosts/frame';
import { GroupsTab, type GroupsView } from './hosts/GroupsTab';
import { hostColumnKeys } from './hosts/hostColumns';
import { hostsInStates, inInventory, parseNodesParam, parseStates } from './hosts/hostRows';
import { HostsTab } from './hosts/HostsTab';
import { RacksTab, type RacksView } from './hosts/RacksTab';
import { defineTabs } from './tabParam';

const TABS = defineTabs(['hosts', 'racks', 'groups']);

const VIEWER_NOTE = 'Host pages need the operator level, as in the BlueBanquise packs.';

/** What makes a box the panel of the tab whose name has this id, and looks like one of Cosmos. */
const panelOf = (name: string) => ({
  role: 'tabpanel',
  'aria-labelledby': name,
  tabIndex: 0,
  className: `focus-visible:focus-indicator focus-visible:ring-inset pt-5 ${HANDS_ON}`,
});

const selectHosts = (s: Snapshot) => s.hosts;
const selectReads = (s: Snapshot) => s.reads;
const selectSources = (s: Snapshot) => s.sources;

/**
 * Every host of the cluster and, in tabs of their own, its racks, where the inventory gives them,
 * and the inventory groups that have a block in `bluebanquise_supervision_checks`.
 * The `state` parameter holds the picked federated states (the watch list links here with the
 * states that need a look), `group` the inventory group whose hosts are listed. A viewer gets the
 * list and the racks, which say no more than the map, but may not read the groups: `group` does
 * nothing. A `tab` that is not there is the hosts, and with neither racks nor groups there are no
 * tabs. Nothing is counted before the host list answers, and no host that needs a look while the
 * packs are waited for. Whoever can act selects hosts, for one action on them all. "Add a probe" is
 * beside the title over the groups, or over the hosts where the site does not give its groups.
 */
export function Hosts() {
  const hosts = useSnapshot(selectHosts);
  const { canRead } = useRole();
  const tabName = useId();
  const [params, setParams] = useSearchParams();
  const { groups, error, retry } = useProbeGroups(canRead);
  const reads = useSnapshot(selectReads);
  const sources = useSnapshot(selectSources);
  const listRead = reads.inventory.asOf !== null;
  const waiting = waitingForStates({ sources, reads });
  // No state can ever come there: the list has none, and no filter on one.
  const noPack = waiting === 'noPack';
  const absent = error?.kind === 'absent';
  const rackCount = useMemo(() => new Set(hosts.flatMap((h) => h.rack ?? [])).size, [hosts]);
  const rack = rackCount > 0;
  const probeGroups = canRead && !absent;
  const tabbed = rack || probeGroups;
  const problem =
    error === null
      ? null
      : absent
        ? "This site does not give the groups' probes."
        : (refusalText(error, "the groups' probes") ?? error.message);
  const asked = TABS.of(params.get('tab'));
  const isThere = { hosts: true, racks: rack, groups: probeGroups }[asked];
  const tab = isThere ? asked : 'hosts';
  const group = (canRead && params.get('group')) || null;
  const stateParam = params.get('state');
  const states = useMemo(() => parseStates(noPack ? null : stateParam), [noPack, stateParam]);
  const nodeParam = params.get('nodes');
  const names = useMemo(() => parseNodesParam(nodeParam), [nodeParam]);
  const known = useMemo(() => new Set(hosts.map((h) => h.name)), [hosts]);
  // Before the host list is read, no host of the set is known to be gone.
  const nodes = useMemo(
    () => (listRead ? inInventory(names, known) : null),
    [listRead, names, known]
  );
  // Null until the groups say who is in the group; a group they do not know has no host.
  const shown = useMemo(() => {
    if (group === null) return hostsInStates(hosts, states, nodes);
    if (groups === null) return null;
    const members = new Set(groups.find((g) => g.name === group)?.hosts);
    return hostsInStates(hosts, states, nodes, members);
  }, [hosts, states, nodes, group, groups]);

  // The state of the tables, kept here: another tab, or an error in its place, unmounts each.
  const navigation = useNavigationType();
  const [sort, setSort] = useState<DataTableSort>(null);
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [columnFilters, setColumnFilters] = useState<Record<string, Set<string>>>({});
  const [groupsView, setGroupsView] = useState<GroupsView>({ kind: null, search: '', sort: null });
  const [racksView, setRacksView] = useState<RacksView>({
    search: '',
    sort: null,
    page: 1,
    showAll: false,
  });
  const changeRacksView = useCallback(
    (change: Partial<RacksView>) => setRacksView((current) => ({ ...current, ...change })),
    []
  );
  const narrowing = JSON.stringify([group, stateParam, nodeParam]);
  const [seen, setSeen] = useState({ narrowing, tab });
  if (seen.narrowing !== narrowing || seen.tab !== tab) {
    setSeen({ narrowing, tab });
    // A link opens the hosts it counts from the first, with no filter left from before. A click on
    // the tab, which replaces the entry, and the back button give the table back as it was.
    const followed = seen.tab !== 'hosts' && tab === 'hosts' && navigation === 'PUSH';
    // The table, while it shows, does so itself for its search, its sort and its column filters.
    if (seen.narrowing !== narrowing || followed) setPage(1);
    if (followed) setColumnFilters({});
  }

  // The names of the selected hosts, kept here for the same reason, and not in the URL. A host that
  // leaves the inventory leaves them, not one that a list not read cannot name; a reader who can no
  // longer act has none, and finds none on becoming an operator again.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  if (!canRead && selected.size > 0) setSelected(new Set());
  if (canRead && listRead && [...selected].some((name) => !known.has(name))) {
    setSelected(new Set([...selected].filter((name) => known.has(name))));
  }

  // The width of the window, a pack or the racks may take a column away, and its sort and its filter
  // with it, which nothing on the page would show any more. It comes back with none.
  const supervision = useSnapshot(hasSupervision);
  const operation = useSnapshot(hasOperation);
  const slurm = useSnapshot(hasSlurm);
  const { wide, roomy } = useWindow();
  const columnKeys = useMemo(
    () => hostColumnKeys({ supervision, operation, slurm, rack, wide, roomy }),
    [supervision, operation, slurm, rack, wide, roomy]
  );
  const isGone = (key: string) => !columnKeys.some((there) => there === key);
  const sortGone = sort !== null && isGone(sort.key);
  const filterGone = Object.keys(columnFilters).some(isGone);
  if (sortGone) setSort(null);
  if (filterGone) {
    // From the filters as they are by now: the link followed above may just have cleared them.
    setColumnFilters((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !isGone(key)))
    );
  }
  if (sortGone || filterGone) setPage(1);

  // Where the groups are, or on the hosts of a site that does not give them. Only the first answer
  // says which: shown before it, the button would leave one for the other. Asked again, the groups
  // leave it where it is.
  const [placed, setPlaced] = useState(false);
  if (!placed && (groups !== null || error !== null)) setPlaced(true);
  const addsProbes = placed && supervision && (tab === 'groups' || (absent && tab === 'hosts'));

  // Hosts, the first tab, has no parameter. A tab change replaces the entry, as on Operations.
  const setTab = (next: string) =>
    setParams(
      (current) =>
        withParams(
          current,
          ['tab'],
          new URLSearchParams(TABS.of(next) === TABS.keys[0] ? {} : { tab: next })
        ),
      { replace: true }
    );

  const total = countText(hosts.length);
  const attention = hosts.filter((h) => h.fed !== 'ok').length;
  const filtered = states.size > 0 || nodes !== null;
  // The filters are the Hosts tab's: over the others, the header counts the whole cluster. With a
  // group, the tab writes the count beside the group's tag.
  const count =
    tab === 'hosts' && filtered && group === null && shown !== null
      ? `${countText(shown.length)} of ${total} hosts`
      : `${total} hosts`;
  // While a pack is waited for the header says so: an unknown host is then no news. A site with no
  // pack will never say which hosts need a look.
  const verdict =
    waiting === null
      ? `${count}, ${countText(attention)} need a look`
      : noPack
        ? count
        : `${count}. ${noDataText(waiting)}`;
  // Before the host list there is no count, only what a viewer is told.
  const counted = listRead ? verdict : null;
  const description = canRead
    ? (counted ?? undefined)
    : [counted?.replace(/\.$/, ''), VIEWER_NOTE]
        .filter((sentence) => sentence !== undefined)
        .join('. ');

  const hostsTab = (
    <HostsTab
      hosts={hosts}
      shown={shown}
      states={states}
      group={group}
      nodes={nodes}
      asked={names}
      narrowing={narrowing}
      reads={reads}
      waiting={waiting}
      columnKeys={columnKeys}
      sort={sort}
      onSortChange={setSort}
      page={page}
      onPageChange={setPage}
      showAll={showAll}
      onShowAllChange={setShowAll}
      columnFilters={columnFilters}
      onColumnFiltersChange={setColumnFilters}
      selectable={canRead}
      selected={selected}
      onSelectedChange={setSelected}
      error={group === null ? null : problem}
      // A route that is not there is not asked again at once: a retry would do nothing.
      onRetry={absent ? undefined : retry}
      notice={group === null && error?.kind === 'refused' ? problem : null}
    />
  );

  // The racks and the groups are as high as they are, and the page scrolls.
  const filled = tab === 'hosts';

  return (
    <div
      className={`flex flex-col gap-6 ${filled ? HANDS_ON : ''}`}
      data-fills-page={filled || undefined}
    >
      <PageHeader
        as="h1"
        title="Hosts"
        description={description}
        actions={
          <>
            <SavedFilters page="hosts" />
            {addsProbes && <AddProbeButton variant="primary" />}
          </>
        }
      />
      {/* The list stays at one place in the tree, tabs or none: they go once the site turns out to
          have no probe groups, and no racks, and must leave the table as the reader has it. */}
      <Tabs value={tab} onChange={setTab} className={filled ? HANDS_ON : undefined}>
        {tabbed && (
          <Tabs.List>
            <Tabs.Trigger value="hosts" badge={listRead ? hosts.length : undefined}>
              <span id={tabName}>Hosts</span>
            </Tabs.Trigger>
            {rack && (
              <Tabs.Trigger value="racks" badge={rackCount}>
                Racks
              </Tabs.Trigger>
            )}
            {probeGroups && (
              <Tabs.Trigger value="groups" badge={groups?.length}>
                Groups
              </Tabs.Trigger>
            )}
          </Tabs.List>
        )}
        {tab === 'hosts' && (
          // As Tabs.Panel draws it, which cannot stay without its tabs.
          <div className={HANDS_ON} {...(tabbed && panelOf(tabName))}>
            {hostsTab}
          </div>
        )}
        {rack && (
          <Tabs.Panel value="racks">
            <RacksTab
              hosts={hosts}
              waiting={waiting}
              view={racksView}
              onViewChange={changeRacksView}
            />
          </Tabs.Panel>
        )}
        {probeGroups && (
          <Tabs.Panel value="groups">
            <GroupsTab
              groups={groups}
              hosts={hosts}
              error={problem}
              onRetry={retry}
              view={groupsView}
              onViewChange={(change) => setGroupsView((current) => ({ ...current, ...change }))}
            />
          </Tabs.Panel>
        )}
      </Tabs>
    </div>
  );
}
