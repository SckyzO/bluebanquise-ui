import { DataTable, type ColumnDef } from '@sckyzo/cosmos-react';
import type { ProbeGroup } from '../../data/model';

const COLUMNS: ColumnDef<ProbeGroup>[] = [
  {
    key: 'name',
    label: 'Group',
    render: (g) => <span className="font-mono">{g.name}</span>,
  },
];

/** The inventory groups that set probes, in the order written, which is the merge order. */
export function GroupsTab({
  groups,
  error,
  onRetry,
}: {
  /** Null while they are not known. */
  groups: ProbeGroup[] | null;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <DataTable
      rows={groups ?? []}
      columns={COLUMNS}
      rowKey={(g) => g.name}
      pagination={false}
      loading={groups === null && error === null}
      error={error}
      onRetry={onRetry}
    />
  );
}
