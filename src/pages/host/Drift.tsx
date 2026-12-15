import { Badge, DataTable, EmptyState, type ColumnDef } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, Scale } from 'lucide-react';
import type { HostDetail } from '../../data/model';
import { Panel } from '../../components/Panel';

const NO_OUTPUT = 'The drift check failed and printed nothing.';

// What the drift probe reported, one finding per line of its output.
function findingsOf(output: string): string[] {
  const lines = output.split('\n').filter((line) => line.trim() !== '');
  return lines.length > 0 ? lines : [NO_OUTPUT];
}

const COLUMNS: ColumnDef<string>[] = [
  {
    key: 'finding',
    label: 'Finding',
    render: (f) => <span className="font-mono text-xs break-words">{f}</span>,
  },
  {
    key: 'status',
    label: 'Status',
    render: () => (
      <Badge intent="danger" icon={CircleX}>
        Differs
      </Badge>
    ),
  },
];

/** The drift check of the host, as the last probe pass left it. */
export function Drift({ supervision }: { supervision: HostDetail['supervision'] }) {
  const drift = supervision.probes.find((p) => p.id === 'drift');
  return (
    <Panel title="Drift" sub="Host against inventory" flush={drift?.ok === false} fill>
      {drift === undefined ? (
        <EmptyState
          compact
          icon={Scale}
          title="Drift check is not enabled"
          description="The group of this host has no drift check."
        />
      ) : drift.ok === null ? (
        <EmptyState
          compact
          icon={Scale}
          title="No drift result yet"
          description="The host was never probed."
        />
      ) : drift.ok ? (
        <p className="flex items-center gap-2 text-sm">
          <Badge intent="success" icon={CircleCheck}>
            Passed
          </Badge>
          Drift check passed: the host matches the inventory.
        </p>
      ) : (
        <DataTable
          aria-label="Drift findings"
          rows={findingsOf(drift.output)}
          columns={COLUMNS}
          rowKey={(f) => f}
          pagination="auto"
          card={false}
        />
      )}
    </Panel>
  );
}
