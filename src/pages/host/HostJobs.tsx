import { DataTable, EmptyState, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { Zap } from 'lucide-react';
import { useMemo } from 'react';
import { NoDataYet } from '../../components/NoDataYet';
import { ShortJobId } from '../../components/JobId';
import { JobResult } from '../../components/JobResult';
import { RefreshError } from '../../components/RefreshError';
import { PACK_NAMES, actionName } from '../../data/actionNames';
import type { ActionJob } from '../../data/model';
import { noDataText, type Unanswered } from '../../data/noData';
import { Panel } from '../../components/Panel';

const SHOWN = 6;
const NONE_OLD: readonly string[] = [];

/** The jobs that ran on the host, newest first, with their progress while they run. */
export function HostJobs({
  jobs,
  waiting,
  old = NONE_OLD,
  listed,
  only = null,
  now,
}: {
  jobs: ActionJob[];
  /** A pack whose list has not come, null when they all have: only then is this all of them. */
  waiting: Unanswered | null;
  /** Why each list that came and is old is so. */
  old?: readonly string[];
  /** BBUI starts no job: it knows those of the packs' lists alone, which stop at 50. */
  listed: boolean;
  /** The one pack of the site that lists its jobs, null when two do. */
  only?: string | null;
  now: number;
}) {
  const rows = useMemo(
    () => [...jobs].sort((a, b) => b.started - a.started).slice(0, SHOWN),
    [jobs]
  );
  const columns = useMemo<ColumnDef<ActionJob>[]>(
    () => [
      { key: 'id', label: 'Job', render: (j) => <ShortJobId id={j.id} /> },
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
        {old.map((error, i) => (
          <RefreshError key={i} error={error} className="mb-2" />
        ))}
        {waiting !== null ? (
          <NoDataYet waiting={waiting} />
        ) : listed ? (
          <EmptyState
            compact
            icon={Zap}
            title={`None among the last 50 jobs of ${only ?? 'each pack'}`}
          />
        ) : (
          <EmptyState
            compact
            icon={Zap}
            title="No action on this host yet"
            description="Probes, maintenances, drains and power actions run on it show up here."
          />
        )}
      </Panel>
    );
  }
  return (
    <Panel title="Actions" sub="Jobs of the packs on this host" flush fill>
      {old.map((error, i) => (
        <RefreshError key={i} error={error} className="px-4 pt-3" />
      ))}
      {waiting !== null && (
        <p className="px-4 pt-3 text-xs text-(--color-text-secondary)">{noDataText(waiting)}</p>
      )}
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
