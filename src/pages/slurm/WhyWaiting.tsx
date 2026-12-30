import { Badge, EmptyState } from '@sckyzo/cosmos-react';
import { Hourglass } from 'lucide-react';
import { useId, useMemo } from 'react';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { countText } from '../../data/clusterSize';
import { knownJobs } from '../../data/jobsOnHosts';
import type { SlurmJob, Snapshot } from '../../data/model';
import { SLURMRESTD } from '../../data/noData';
import { useSnapshot } from '../../data/source';
import { waitingBy } from './waiting';

const selectRead = (s: Snapshot) => s.reads.jobs;

const LINES = [
  ['reason', 'By reason'],
  ['partition', 'By partition'],
  ['user', 'By user'],
] as const;

function Line({
  title,
  pending,
  of,
}: {
  title: string;
  pending: readonly SlurmJob[];
  of: (typeof LINES)[number][0];
}) {
  const id = useId();
  const { first, more } = useMemo(() => waitingBy(pending, of), [pending, of]);
  return (
    <div className="flex flex-col gap-x-2 gap-y-1 sm:flex-row sm:items-baseline">
      <span id={id} className="w-32 shrink-0 text-sm text-(--color-text-secondary)">
        {title}
      </span>
      <ul aria-labelledby={id} className="flex min-w-0 flex-wrap items-center gap-2">
        {first.map(({ name, jobs }) => (
          <li key={name} className="flex max-w-full min-w-0">
            {/* The badge puts what it holds in a `bdi`: the row whose text can be cut. */}
            <Badge size="sm" className="max-w-full [&>bdi]:flex [&>bdi]:min-w-0">
              {/* A reason can be a sentence of Slurm's. */}
              <span className="max-w-72 min-w-0 truncate" title={name}>
                {name}
              </span>{' '}
              <b className="ms-1 shrink-0">{countText(jobs)}</b>
            </Badge>
          </li>
        ))}
        {more > 0 && (
          <li className="text-xs text-(--color-text-secondary)">and {countText(more)} more</li>
        )}
      </ul>
    </div>
  );
}

/** Why the pending jobs wait, for a site with slurmrestd: too many to read one by one. */
export function WhyWaiting() {
  const jobs = useSnapshot(knownJobs);
  const read = useSnapshot(selectRead);
  const title = 'Why jobs wait';
  if (jobs === null) {
    return (
      <Panel title={title}>
        <NoDataYet waiting={{ read, source: SLURMRESTD }} />
      </Panel>
    );
  }
  const { pending } = jobs;
  return (
    <Panel title={title} sub={`${countText(pending.length)} pending`}>
      {pending.length === 0 ? (
        <EmptyState
          compact
          icon={Hourglass}
          title="No pending job"
          description="Every job submitted has started."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {LINES.map(([of, name]) => (
            <Line key={of} title={name} pending={pending} of={of} />
          ))}
        </div>
      )}
    </Panel>
  );
}
