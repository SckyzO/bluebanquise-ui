import { useMemo } from 'react';
import { ActionsTable } from '../../components/ActionsTable';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import type { Snapshot } from '../../data/model';
import { reasonOf } from '../../data/noData';
import { useSnapshot } from '../../data/source';

const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;
const selectReads = (s: Snapshot) => s.reads;

export function SlurmActions() {
  const actions = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const { slurmSummary, slurmJobs } = useSnapshot(selectReads);
  const rows = useMemo(
    () =>
      actions
        .filter((j) => j.pack === 'slurm')
        .sort((a, b) => b.started - a.started)
        .slice(0, 7),
    [actions]
  );
  return (
    <Panel
      title="Last Slurm actions"
      sub="Drain and resume through the Slurm pack: one root-owned wrapper, run through one sudo rule"
      flush={slurmJobs.asOf !== null}
    >
      {slurmJobs.asOf === null ? (
        <NoDataYet waiting={{ read: reasonOf(slurmSummary, slurmJobs), source: 'Slurm' }} />
      ) : (
        <ActionsTable
          rows={rows}
          now={now}
          label="Slurm drains and resumes"
          emptyDescription="Drains and resumes show up here as soon as one is run."
        />
      )}
    </Panel>
  );
}
