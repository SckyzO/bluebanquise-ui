import { DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { JobResult } from '../../components/JobResult';
import { PACK_NAMES, actionName } from '../../data/actionNames';
import type { ActionJob } from '../../data/model';
import { Panel } from '../../components/Panel';

const SHOWN = 6;

/** The jobs that ran on the host, newest first, with their progress while they run. */
export function HostJobs({ jobs, now }: { jobs: ActionJob[]; now: number }) {
  const rows = useMemo(
    () => [...jobs].sort((a, b) => b.started - a.started).slice(0, SHOWN),
    [jobs]
  );
  const columns = useMemo<ColumnDef<ActionJob>[]>(
    () => [
      { key: 'id', label: 'Job', render: (j) => <span className="font-mono">{j.id}</span> },
      {
        key: 'action',
        label: 'Action',
        render: (j) => (
          <>
            <span className="text-(--color-text-secondary)">{PACK_NAMES[j.pack]}: </span>
            {actionName(j.pack, j.action)}
          </>
        ),
      },
      { key: 'by', label: 'By', render: (j) => j.by },
      { key: 'result', label: 'Result', render: (j) => <JobResult job={j} /> },
      { key: 'when', label: 'When', render: (j) => <RelativeTime value={j.started} now={now} /> },
    ],
    [now]
  );
  if (rows.length === 0) {
    return (
      <Panel title="Actions" sub="Jobs of the packs on this host" fill>
        <p className="text-sm text-(--color-text-secondary)">No action on this host yet.</p>
      </Panel>
    );
  }
  return (
    <Panel title="Actions" sub="Jobs of the packs on this host" flush fill>
      <DataTable
        aria-label="Actions on this host"
        rows={rows}
        columns={columns}
        rowKey={(j) => j.id}
        pagination="auto"
        card={false}
      />
    </Panel>
  );
}
