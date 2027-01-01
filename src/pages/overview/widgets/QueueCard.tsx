// The queue of Slurm: how many jobs wait, and why.
import { EmptyState, Link } from '@sckyzo/cosmos-react';
import { Hourglass } from 'lucide-react';
import { usePageAccess } from '../../../app/pages';
import { useRole } from '../../../app/role';
import { NoDataYet } from '../../../components/NoDataYet';
import { Panel } from '../../../components/Panel';
import { RefreshError } from '../../../components/RefreshError';
import { WIDGET_INFO } from '../../../components/widgetLines';
import { countText } from '../../../data/clusterSize';
import type { Snapshot } from '../../../data/model';
import { readRefreshError } from '../../../data/refreshError';
import { useSnapshot } from '../../../data/source';
import { selectNodesState } from '../../slurm/selectors';

const selectCounts = (s: Snapshot) => s.jobCounts;
const selectSummary = (s: Snapshot) => s.reads.slurmSummary;

/** From the text of Slurm's summary, which every role reads: the jobs themselves are an operator's. */
function Totals() {
  const counts = useSnapshot(selectCounts);
  const read = useSnapshot(selectSummary);
  const { waiting, notRead } = useSnapshot(selectNodesState);
  const { canRead } = useRole();
  if (waiting !== null) return <NoDataYet waiting={waiting} />;
  if (counts === null) {
    return (
      <EmptyState
        compact
        icon={Hourglass}
        title="No data"
        description={notRead ?? 'Slurm does not count its jobs'}
      />
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex gap-8">
        {[['Waiting', counts.pending] as const, ['Running', counts.running] as const].map(
          ([name, jobs]) => (
            <div key={name} className="flex flex-col">
              <dt className="text-xs text-(--color-text-secondary)">{name}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{countText(jobs)}</dd>
            </div>
          )
        )}
      </dl>
      <p className="text-sm text-(--color-text-secondary)">
        {canRead
          ? 'Why they wait needs slurmrestd, which this site has not set up.'
          : 'Why they wait needs the operator level.'}
      </p>
      <RefreshError error={readRefreshError(read, 'Slurm')} />
    </div>
  );
}

export function QueueCard() {
  const canOpen = usePageAccess()('/slurm') === 'open';
  return (
    <Panel
      title={WIDGET_INFO.queue.title}
      sub="Jobs that wait"
      fill
      action={
        canOpen && (
          <Link href="/slurm">
            Slurm <span aria-hidden="true">→</span>
          </Link>
        )
      }
    >
      <Totals />
    </Panel>
  );
}
