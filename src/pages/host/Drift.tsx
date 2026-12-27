import { Badge, DataTable, EmptyState, type ColumnDef } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, Scale } from 'lucide-react';
import type { Host, HostDetail, ReadState } from '../../data/model';
import { Panel } from '../../components/Panel';
import { driftOf, driftSkipped, findingsOf } from './findings';
import { NoHostData } from './NoHostData';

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
export function Drift({
  host,
  supervision,
  read,
}: {
  host: Host;
  supervision: HostDetail['supervision'];
  /** The read that gives `supervision`. */
  read: ReadState;
}) {
  if (supervision === null) {
    return (
      <Panel title="Drift" sub="Host against inventory" fill>
        <NoHostData host={host} read={read} />
      </Panel>
    );
  }
  const drift = driftOf(supervision);
  const skipped = drift?.ok === false && driftSkipped(supervision);
  return (
    <Panel title="Drift" sub="Host against inventory" flush={drift?.ok === false && !skipped} fill>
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
          // A pass may have run without it: only a host with no pass was never probed.
          description={supervision.lastProbe === null ? 'The host was never probed.' : undefined}
        />
      ) : drift.ok ? (
        <p className="flex items-center gap-2 text-sm">
          <Badge intent="success" icon={CircleCheck}>
            Passed
          </Badge>
          Drift check passed: the host matches the inventory.
        </p>
      ) : skipped ? (
        <EmptyState
          compact
          icon={Scale}
          title="Drift check did not run"
          description="The SSH connection to the host failed: nothing was compared."
        />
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
