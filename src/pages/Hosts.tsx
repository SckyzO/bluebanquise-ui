import { DataTable, PageHeader, Tag, type ColumnDef } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { WORST_FIRST, statesParam } from '../app/watchList';
import { badgeLabel } from '../components/badgeLabel';
import { SavedFilters } from '../components/SavedFilters';
import { NodeStateBadge } from '../components/NodeStateBadge';
import { ToggleChip } from '../components/ToggleChip';
import { POWER_LABEL, slurmCellState } from '../components/mapLayers';
import type { Host, Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { fold } from '../data/nodeset';
import type { PackState } from '../data/wire';
import { hostsInStates, inInventory, parseNodesParam, parseStates } from './hosts/hostRows';
import { withParams } from '../app/withParams';

const STATE_CHIPS: Record<PackState, { label: string; icon: LucideIcon }> = {
  error: { label: 'Error', icon: CircleX },
  unknown: { label: 'Unknown', icon: CircleHelp },
  maintenance: { label: 'Maintenance', icon: Wrench },
  ok: { label: 'OK', icon: CircleCheck },
};

const NOT_IN_SUPERVISION = 'Not in Supervision';

/** Down first, then what needs a look, then what works; a host without Slurm comes last. */
const SLURM_ORDER: ReturnType<typeof slurmCellState>[] = [
  'down',
  'unknown',
  'drain',
  'alloc',
  'mix',
  'idle',
  'none',
];

const selectHosts = (s: Snapshot) => s.hosts;

const distinct = (hosts: Host[], value: (h: Host) => string) =>
  [...new Set(hosts.map(value))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const packBadge = (state: PackState | undefined) =>
  state === undefined ? '—' : <NodeStateBadge layer="sup" state={state} />;

/**
 * Every host of the cluster, in a table that sorts, searches and filters. The `state` parameter
 * holds the picked federated states (the watch list links here with the states that need a look).
 * A viewer gets the list, which says no more than the map, but no link to the host pages.
 */
export function Hosts() {
  const hosts = useSnapshot(selectHosts);
  const { canAct } = useRole();
  const [params, setParams] = useSearchParams();
  const stateParam = params.get('state');
  const states = useMemo(() => parseStates(stateParam), [stateParam]);
  const nodeParam = params.get('nodes');
  const names = useMemo(() => parseNodesParam(nodeParam), [nodeParam]);
  const nodes = useMemo(
    () => inInventory(names, new Set(hosts.map((h) => h.name))),
    [names, hosts]
  );
  const shown = useMemo(() => hostsInStates(hosts, states, nodes), [hosts, states, nodes]);

  const counts = useMemo(() => {
    const byState = { error: 0, unknown: 0, maintenance: 0, ok: 0 } satisfies Record<
      PackState,
      number
    >;
    for (const h of hosts) byState[h.fed] += 1;
    return byState;
  }, [hosts]);

  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'name',
        label: 'Host',
        render: (h) => <span className="font-mono">{h.name}</span>,
        sortable: true,
        sortValue: (h) => h.name,
        searchValue: (h) => h.name,
      },
      {
        key: 'state',
        label: 'State',
        render: (h) => <NodeStateBadge layer="fed" state={h.fed} />,
        sortable: true,
        sortValue: (h) => WORST_FIRST.indexOf(h.fed),
      },
      {
        key: 'group',
        label: 'Group',
        render: (h) => <span className="font-mono">{h.group}</span>,
        sortable: true,
        sortValue: (h) => h.group,
        filterable: true,
        filterValue: (h) => h.group,
        filterOptions: distinct(hosts, (h) => h.group),
      },
      {
        key: 'rack',
        label: 'Rack',
        render: (h) => <span className="font-mono">{h.rack}</span>,
        sortable: true,
        sortValue: (h) => h.rack,
        filterable: true,
        filterValue: (h) => h.rack,
        filterOptions: distinct(hosts, (h) => h.rack),
      },
      {
        key: 'supervision',
        label: 'Supervision',
        render: (h) => packBadge(h.packs.supervision),
        sortable: true,
        // A host the pack does not report comes after the ones it reports as OK.
        sortValue: (h) =>
          h.packs.supervision === undefined
            ? WORST_FIRST.length
            : WORST_FIRST.indexOf(h.packs.supervision),
        filterable: true,
        filterValue: (h) =>
          h.packs.supervision === undefined
            ? NOT_IN_SUPERVISION
            : STATE_CHIPS[h.packs.supervision].label,
        filterOptions: [...WORST_FIRST.map((s) => STATE_CHIPS[s].label), NOT_IN_SUPERVISION],
      },
      {
        key: 'power',
        label: 'Power',
        render: (h) => POWER_LABEL[h.power],
        filterable: true,
        filterValue: (h) => POWER_LABEL[h.power],
        filterOptions: Object.values(POWER_LABEL),
      },
      {
        key: 'slurm',
        label: 'Slurm',
        render: (h) => {
          const state = slurmCellState(h);
          return state === 'none' ? '—' : <NodeStateBadge layer="slurm" state={state} />;
        },
        sortable: true,
        sortValue: (h) => SLURM_ORDER.indexOf(slurmCellState(h)),
        filterable: true,
        filterValue: (h) => badgeLabel('slurm', slurmCellState(h)),
        filterOptions: SLURM_ORDER.map((state) => badgeLabel('slurm', state)),
      },
    ],
    [hosts]
  );

  const search = params.get('q') ?? '';
  const setSearch = (q: string) =>
    setParams((current) => withParams(current, ['q'], new URLSearchParams(q === '' ? {} : { q })), {
      replace: true,
    });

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

  const dropNodes = () =>
    setParams((current) => withParams(current, ['nodes'], new URLSearchParams()), {});

  const total = hosts.length;
  const attention = total - counts.ok;
  const description = `${states.size === 0 && nodes === null ? `${total} hosts` : `${shown.length} of ${total} hosts`}, ${attention} need a look${
    canAct ? '' : '. Host pages need the operator level, as in the BlueBanquise packs.'
  }`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Hosts"
        description={description}
        actions={<SavedFilters page="hosts" />}
      />
      <div className="flex flex-wrap gap-2">
        <div role="group" aria-label="State" className="flex flex-wrap gap-2">
          {WORST_FIRST.map((state) => (
            <ToggleChip
              key={state}
              label={`${STATE_CHIPS[state].label} (${counts[state]})`}
              icon={STATE_CHIPS[state].icon}
              pressed={states.has(state)}
              onToggle={() => toggle(state)}
            />
          ))}
        </div>
        {nodes !== null && <Tag onRemove={dropNodes}>Nodes {fold(nodes)}</Tag>}
      </div>
      <DataTable
        data-shortcut-filter=""
        rows={shown}
        columns={columns}
        rowKey={(h) => h.name}
        rowHref={canAct ? (h) => `/hosts/${h.name}` : undefined}
        searchValue={search}
        onSearchChange={setSearch}
        pageSize={50}
        emptyTitle="No host matches these filters"
        emptyDescription="Clear the search, the node set, the state chips or the column filters to see more."
      />
    </div>
  );
}
