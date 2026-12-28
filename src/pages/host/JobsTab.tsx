import { useMemo } from 'react';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { AppTable } from '../../components/table/AppTable';
import { jobColumns, jobPhone } from '../../components/table/jobColumns';
import { useWindow } from '../../components/table/widths';
import type { ReadState, SlurmJob, Snapshot } from '../../data/model';
import { SLURMRESTD } from '../../data/noData';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';
import { NoJobs } from './JobsCard';
import type { PackInput } from './production';

const selectNow = (s: Snapshot) => s.now;
const idOf = (j: SlurmJob) => j.id;

/** The Slurm jobs running on the host, newest start first; when none, the Jobs card's words. */
export function JobsTab({
  input,
  jobs,
  read,
}: {
  input: PackInput;
  jobs: SlurmJob[];
  /** The read that gives `jobs`. */
  read: ReadState;
}) {
  const now = useSnapshot(selectNow);
  const { wide } = useWindow();
  const columns = useMemo(() => jobColumns('host', now, !wide), [now, wide]);
  const phone = useMemo(() => jobPhone('host', now), [now]);
  const old = readRefreshError(read, SLURMRESTD);
  if (jobs.length === 0) {
    return (
      <Panel title="Jobs">
        <RefreshError error={old} className="mb-2" />
        {read.asOf === null ? (
          <NoDataYet waiting={{ read, source: SLURMRESTD }} />
        ) : (
          <NoJobs input={input} now={now} />
        )}
      </Panel>
    );
  }
  return (
    <Panel title="Jobs" sub="Running on this node" flush>
      <RefreshError error={old} className="px-4 pt-3" />
      <AppTable
        place="card"
        aria-label="Jobs on this host"
        rows={jobs}
        columns={columns}
        phone={phone}
        rowKey={idOf}
      />
    </Panel>
  );
}
