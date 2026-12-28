import { useMemo } from 'react';
import { Panel } from '../../components/Panel';
import { AppTable } from '../../components/table/AppTable';
import { jobColumns, jobPhone } from '../../components/table/jobColumns';
import { useWindow } from '../../components/table/widths';
import type { SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { NoJobs } from './JobsCard';
import type { PackInput } from './production';

const selectNow = (s: Snapshot) => s.now;
const idOf = (j: SlurmJob) => j.id;

/** The Slurm jobs running on the host, newest start first; when none, the Jobs card's words. */
export function JobsTab({ input, jobs }: { input: PackInput; jobs: SlurmJob[] }) {
  const now = useSnapshot(selectNow);
  const { wide } = useWindow();
  const columns = useMemo(() => jobColumns('host', now, !wide), [now, wide]);
  const phone = useMemo(() => jobPhone('host', now), [now]);
  if (jobs.length === 0) {
    return (
      <Panel title="Jobs">
        <NoJobs input={input} now={now} />
      </Panel>
    );
  }
  return (
    <Panel title="Jobs" sub="Running on this node" flush>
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
