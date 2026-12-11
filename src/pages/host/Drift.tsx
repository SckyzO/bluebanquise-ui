import { Badge, DataTable, EmptyState, type ColumnDef } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, Scale } from 'lucide-react';
import { useMemo } from 'react';
import type { HostDetail } from '../../data/model';
import { Panel } from './Panel';

type Row = { key: string; value: string; inventory: string; found: string; differs: boolean };

// What the inventory says of the host, one row per fact. A drift check that passed found them as
// they are; one that failed reports its own findings, which the table puts next to what the
// inventory says.
function rowsOf({ inventory: h, supervision }: HostDetail): Row[] | null {
  const drift = supervision.probes.find((p) => p.name === 'drift');
  if (drift === undefined || drift.ok === null) return null;
  if (!drift.ok) {
    return drift.output.split('\n').map((finding, i) => ({
      key: `finding-${i}`,
      value: 'Drift',
      inventory: 'as the inventory declares it',
      found: finding,
      differs: true,
    }));
  }
  const facts: [string, string | null][] = [
    ['Hardware', h.hw],
    ['OS', h.os],
    ['eth0', h.ip],
    ['ib0', h.ibIp],
    ['BMC', h.bmcIp],
  ];
  return facts
    .filter((f): f is [string, string] => f[1] !== null)
    .map(([value, fact]) => ({ key: value, value, inventory: fact, found: fact, differs: false }));
}

const COLUMNS: ColumnDef<Row>[] = [
  { key: 'value', label: 'Value', render: (r) => r.value },
  {
    key: 'inventory',
    label: 'Inventory',
    render: (r) => <span className="font-mono text-xs">{r.inventory}</span>,
  },
  {
    key: 'found',
    label: 'Found',
    render: (r) => <span className="font-mono text-xs break-words">{r.found}</span>,
  },
  {
    key: 'status',
    label: 'Status',
    render: (r) =>
      r.differs ? (
        <Badge intent="danger" icon={CircleX}>
          Differs
        </Badge>
      ) : (
        <Badge intent="success" icon={CircleCheck}>
          Match
        </Badge>
      ),
  },
];

/** The drift check of the host: the inventory value next to the one the host has. */
export function Drift({ detail }: { detail: HostDetail }) {
  const rows = useMemo(() => rowsOf(detail), [detail]);
  const enabled = detail.inventory.probes.some(([name]) => name === 'drift');
  return (
    <Panel title="Drift" sub="Host against inventory" flush>
      {rows === null ? (
        <EmptyState
          compact
          icon={Scale}
          title={enabled ? 'No drift result yet' : 'Drift check is not enabled'}
          description={
            enabled ? 'The host was never probed.' : 'The group of this host has no drift check.'
          }
        />
      ) : (
        <DataTable aria-label="Drift" rows={rows} columns={COLUMNS} rowKey={(r) => r.key} />
      )}
    </Panel>
  );
}
