// The table of the Hosts page: its columns, in their order and widths, and the two lines of a host's
// card on a phone.
import type { ColumnDef } from '@sckyzo/cosmos-react';
import { WORST_FIRST } from '../../app/watchList';
import { badgeLabel } from '../../components/badgeLabel';
import {
  POWER_LABEL,
  powerCellState,
  powerLayerState,
  shownSlurmState,
  slurmCellState,
} from '../../components/mapLayers';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { SlurmStateBadge } from '../../components/SlurmStateBadge';
import type { AppTableProps } from '../../components/table/AppTable';
import { Cut, Nothing } from '../../components/table/cells';
import { factText, knownFacts } from '../../data/inventoryFacts';
import type { Host } from '../../data/model';
import { For, ForAndReason, HostName, Reason } from './hostCells';
import type { HostReason } from './hostReasons';

const ORDER = [
  'name',
  'state',
  'for',
  'reason',
  'supervision',
  'power',
  'slurm',
  'group',
  'rack',
] as const;

export type HostColumnKey = (typeof ORDER)[number];

/**
 * The columns there are. A pack that the site does not have gives none, and a site with none has no
 * state to explain; nor is there a rack that no host has. Below 1600 px Supervision leaves, below
 * 1400 the group too.
 */
export function hostColumnKeys({
  supervision,
  operation,
  slurm,
  rack,
  wide,
  roomy,
}: Record<'supervision' | 'operation' | 'slurm' | 'rack' | 'wide' | 'roomy', boolean>) {
  const state = supervision || operation || slurm;
  const there: Record<HostColumnKey, boolean> = {
    name: true,
    state,
    for: state,
    reason: state,
    supervision: supervision && wide,
    power: operation,
    slurm,
    group: roomy,
    rack,
  };
  return ORDER.filter((key) => there[key]);
}

const POWER_ORDER: Host['power'][] = ['bmc', 'off', 'unknown', 'on'];

/** Down first, then what needs a look, then what works; a host without Slurm comes last. */
const SLURM_ORDER: ReturnType<typeof slurmCellState>[] = [
  'down',
  'unknown',
  'drain',
  'resuming',
  'alloc',
  'mix',
  'idle',
  'none',
];

const NOT_IN_SUPERVISION = 'Not in Supervision';

const supervisionWord = ({ packs: { supervision } }: Host) =>
  supervision === undefined ? NOT_IN_SUPERVISION : badgeLabel('sup', supervision);

const distinct = (hosts: Host[], value: (h: Host) => string) =>
  [...new Set(hosts.map(value))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/**
 * A column as wide as the longest of these names, in bounds. 0.525rem is a mono character at the
 * text size of a cell, 2rem the padding of the cell.
 */
export function nameWidth(names: readonly string[]): string {
  const longest = names.reduce((most, name) => Math.max(most, name.length), 0);
  return `${Math.min(12, Math.max(6, longest * 0.525 + 2))}rem`;
}

interface Input {
  keys: readonly HostColumnKey[];
  /** Why each host that is not OK is not, as the reader may see it. */
  reasons: ReadonlyMap<string, HostReason>;
  /** Whether the reader can open a host. */
  canRead: boolean;
  /** Whether the summary of Slurm has ever answered. */
  slurmRead: boolean;
}

/** The columns named by `keys`. Every host of the inventory gives the widths and the filters. */
export function hostColumns({
  keys,
  reasons,
  canRead,
  slurmRead,
  hosts,
  supervision,
}: Input & {
  hosts: Host[];
  /** Whether the site has Supervision, whose column may not be there. */
  supervision: boolean;
}): ColumnDef<Host>[] {
  const known = knownFacts(hosts);
  // Never empty: the column shows only when some host has a rack.
  const rackText = (h: Host) => factText(h, 'rack', known) ?? '';
  const slurmState = (h: Host) => shownSlurmState(h, slurmRead);
  const columns: Record<HostColumnKey, Omit<ColumnDef<Host>, 'key'>> = {
    name: {
      label: 'Host',
      width: nameWidth(hosts.map((h) => h.name)),
      render: (h) => <HostName name={h.name} opens={canRead} />,
      sortable: true,
      sortValue: (h) => h.name,
      // With what the columns that leave a narrow window say, so that a search finds the same hosts
      // at every width. A line each: no search matches across two.
      searchValue: (h) =>
        [h.name, h.group, ...(supervision ? [supervisionWord(h)] : [])].join('\n'),
    },
    state: {
      label: 'State',
      width: '9rem',
      render: (h) => <NodeStateBadge layer="fed" state={h.fed} />,
      sortable: true,
      sortValue: (h) => WORST_FIRST.indexOf(h.fed),
    },
    for: {
      label: 'For',
      width: '6rem',
      align: 'end',
      render: (h) => {
        const reason = reasons.get(h.name);
        return reason && <For since={reason.since} />;
      },
      sortable: true,
      // The oldest first. The table puts a null last in both orders.
      sortValue: (h) => reasons.get(h.name)?.since ?? null,
    },
    reason: {
      label: 'Reason',
      minWidth: '12rem',
      render: (h) => {
        const reason = reasons.get(h.name);
        return reason && <Reason host={h.name} text={reason.text} opens={canRead} />;
      },
      sortable: true,
      sortValue: (h) => reasons.get(h.name)?.text?.toLowerCase() ?? null,
      searchValue: (h) => reasons.get(h.name)?.text ?? '',
    },
    supervision: {
      label: 'Supervision',
      width: '10.5rem',
      render: ({ packs }) =>
        packs.supervision === undefined ? (
          <Nothing word="not in Supervision" />
        ) : (
          <NodeStateBadge layer="sup" state={packs.supervision} />
        ),
      sortable: true,
      // A host the pack does not report comes after the ones it reports as OK.
      sortValue: ({ packs }) =>
        packs.supervision === undefined
          ? WORST_FIRST.length
          : WORST_FIRST.indexOf(packs.supervision),
      filterable: true,
      filterValue: supervisionWord,
      filterOptions: [...WORST_FIRST.map((s) => badgeLabel('sup', s)), NOT_IN_SUPERVISION],
    },
    power: {
      label: 'Power',
      width: '8rem',
      render: (h) => <NodeStateBadge layer="power" state={powerLayerState(h)} />,
      sortable: true,
      sortValue: (h) => POWER_ORDER.indexOf(powerCellState(h)),
      filterable: true,
      filterValue: (h) => POWER_LABEL[powerCellState(h)],
      filterOptions: Object.values(POWER_LABEL),
    },
    slurm: {
      label: 'Slurm',
      width: '8rem',
      render: (h) => {
        const state = slurmState(h);
        return state === 'none' ? (
          <Nothing word="not a Slurm node" />
        ) : (
          <SlurmStateBadge host={h} state={state} />
        );
      },
      sortable: true,
      sortValue: (h) => SLURM_ORDER.indexOf(slurmState(h)),
      filterable: true,
      filterValue: (h) => badgeLabel('slurm', slurmState(h)),
      filterOptions: SLURM_ORDER.map((state) => badgeLabel('slurm', state)),
    },
    group: {
      label: 'Group',
      width: nameWidth(hosts.map((h) => h.group)),
      render: (h) => (
        <span className="font-mono">
          <Cut text={h.group} />
        </span>
      ),
      sortable: true,
      sortValue: (h) => h.group,
      filterable: true,
      filterValue: (h) => h.group,
      filterOptions: distinct(hosts, (h) => h.group),
    },
    rack: {
      label: 'Rack',
      width: '6.5rem',
      render: (h) => (
        <span className="font-mono">
          <Cut text={rackText(h)} />
        </span>
      ),
      sortable: true,
      // The bare rack: the table puts a null last in both orders.
      sortValue: (h) => h.rack,
      filterable: true,
      filterValue: rackText,
      filterOptions: distinct(hosts, rackText),
    },
  };
  return keys.map((key) => ({ key, ...columns[key] }));
}

/**
 * The two lines of a host on a phone: its name and its state, then for how long it has not been OK
 * and why, or, on a host that is, its Slurm state and its rack. The second line of a host that is
 * not OK is a dash when nothing says why.
 */
export function hostLines({
  keys,
  reasons,
  canRead,
  slurmRead,
}: Input): NonNullable<AppTableProps<Host>['phone']> {
  const hasState = keys.includes('state');
  const facts = (h: Host) => {
    const slurm = keys.includes('slurm') ? shownSlurmState(h, slurmRead) : 'none';
    return [slurm === 'none' ? null : `Slurm: ${badgeLabel('slurm', slurm)}`, h.rack].filter(
      (fact) => fact !== null
    );
  };
  const second = (h: Host) => {
    if (hasState && h.fed !== 'ok') {
      const { text, since } = reasons.get(h.name) ?? { text: null, since: null };
      if (text === null) return <Nothing word="unknown" />;
      return <ForAndReason since={since} text={text} />;
    }
    return facts(h).join(' · ') || null;
  };
  return (h) => ({
    first: (
      <>
        <HostName name={h.name} opens={canRead} />
        {hasState && <NodeStateBadge layer="fed" state={h.fed} />}
      </>
    ),
    second: second(h),
  });
}
