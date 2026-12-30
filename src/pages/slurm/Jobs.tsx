import { SegmentedControl } from '@sckyzo/cosmos-react';
import { useMemo, useState } from 'react';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { AppTable } from '../../components/table/AppTable';
import { jobColumns, jobPhone } from '../../components/table/jobColumns';
import { useWindow } from '../../components/table/widths';
import { countText } from '../../data/clusterSize';
import { knownJobs } from '../../data/jobsOnHosts';
import type { SlurmJob, Snapshot } from '../../data/model';
import { SLURMRESTD } from '../../data/noData';
import { useSnapshot } from '../../data/source';

const selectRead = (s: Snapshot) => s.reads.jobs;
const selectNow = (s: Snapshot) => s.now;

type View = 'running' | 'pending';
const OPTIONS = [
  { value: 'running' as const, label: 'Running' },
  { value: 'pending' as const, label: 'Pending' },
];

const LABELS = {
  running: { searchPlaceholder: 'Search a job, a user or a node' },
  // On no node yet.
  pending: { searchPlaceholder: 'Search a job or a user' },
};
const idOf = (j: SlurmJob) => j.id;

export function Jobs() {
  const jobs = useSnapshot(knownJobs);
  const read = useSnapshot(selectRead);
  const now = useSnapshot(selectNow);
  const [view, setView] = useState<View>('running');
  const { roomy } = useWindow();
  const columns = useMemo(() => jobColumns(view, now, !roomy), [view, now, roomy]);
  const phone = useMemo(() => jobPhone(view, now), [view, now]);
  if (jobs === null) {
    return (
      <Panel title="Jobs">
        <NoDataYet waiting={{ read, source: SLURMRESTD }} />
      </Panel>
    );
  }
  const rows = jobs[view];
  const none = rows.length === 0;
  return (
    <Panel
      title="Jobs"
      sub={`${countText(jobs.running.length)} running and ${countText(jobs.pending.length)} pending, from slurmrestd`}
      action={
        <SegmentedControl
          aria-label="Jobs"
          size="sm"
          options={OPTIONS}
          value={view}
          onChange={setView}
        />
      }
      flush
    >
      <AppTable
        // The other list starts with no search, no sort and no filter, on its first page.
        key={view}
        place="card"
        aria-label={view === 'running' ? 'Running jobs' : 'Pending jobs'}
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={idOf}
        defaultSearchValue=""
        labels={LABELS[view]}
        emptyTitle={
          none ? (view === 'running' ? 'No running job' : 'No pending job') : 'No job matches'
        }
        emptyDescription={
          none
            ? view === 'running'
              ? 'Slurm runs no job right now.'
              : 'Every job submitted has started.'
            : 'Clear the search or the column filters to see more.'
        }
      />
    </Panel>
  );
}
