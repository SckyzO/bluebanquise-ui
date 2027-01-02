// The queue of Slurm: how many jobs wait, and why, by partition or by reason.
import { EmptyState } from '@sckyzo/cosmos-react';
import { Hourglass } from 'lucide-react';
import { useMemo } from 'react';
import { usePageAccess } from '../../../app/pages';
import { useRole } from '../../../app/role';
import { useHasTool } from '../../../app/site';
import { useTimeZone } from '../../../app/time';
import { NoDataYet } from '../../../components/NoDataYet';
import { Panel } from '../../../components/Panel';
import { RefreshError } from '../../../components/RefreshError';
import { WIDGET_INFO } from '../../../components/widgetLines';
import { formatDuration } from '../../../data/age';
import { countText } from '../../../data/clusterSize';
import { knownJobs } from '../../../data/jobsOnHosts';
import { SLURMRESTD } from '../../../data/noData';
import { heldError, readRefreshError } from '../../../data/refreshError';
import { selectJobCounts, selectNow, selectReads, useSnapshot } from '../../../data/source';
import { noFreshDataSince } from '../../operations/missing';
import { selectCountsState } from '../../slurm/selectors';
import { useOverviewChoices } from '../overviewChoices';
import { AllOf, More } from './links';
import { queueOf, type QueuePartition, type Waiting } from './queue';

const TITLE = WIDGET_INFO.queue.title;
const SOFT = 'text-(--color-text-secondary)';
const MOST_REASONS = 4;
const MOST_PARTITIONS = 5;

/** The reasons of Slurm that most jobs have. Any other shows as Slurm gives it, in gray. */
const REASONS: Readonly<Record<string, { words: string; color?: string }>> = {
  Priority: { words: 'behind other jobs', color: 'bg-brand-500' },
  Resources: { words: 'no free node of that size', color: 'bg-cyan-500' },
  QOSMaxCpuPerUserLimit: { words: 'the user is at their limit', color: 'bg-amber-500' },
  BeginTime: { words: 'starts later' },
};
const knownReason = (name: string) => (Object.hasOwn(REASONS, name) ? REASONS[name] : undefined);
const colorOf = (name: string) =>
  `${knownReason(name)?.color ?? 'bg-gray-400'} forced-color-adjust-none`;

/** From the text of Slurm's summary, which every role reads: the jobs themselves are an operator's. */
function Totals({ hasJobs }: { hasJobs: boolean }) {
  const counts = useSnapshot(selectJobCounts);
  const { waiting, notRead, oldSince } = useSnapshot(selectCountsState);
  const { slurmSummary } = useSnapshot(selectReads);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  if (waiting !== null) return <NoDataYet waiting={waiting} />;
  if (notRead === null && oldSince !== null) {
    return (
      <EmptyState
        compact
        icon={Hourglass}
        title={noFreshDataSince('Slurm', oldSince, now, timeZone)}
        description={readRefreshError(slurmSummary, 'Slurm') ?? undefined}
      />
    );
  }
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
  const totals = [
    ['Waiting', counts.pending],
    ['Running', counts.running],
  ] as const;
  return (
    <>
      <dl className="flex gap-8">
        {totals.map(([name, jobs]) => (
          <div key={name}>
            <dt className={`text-xs ${SOFT}`}>{name}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{countText(jobs)}</dd>
          </div>
        ))}
      </dl>
      <p className={`mt-3 text-sm ${SOFT}`}>
        {hasJobs
          ? 'Why they wait needs the operator level.'
          : 'Why they wait needs slurmrestd, which this site has not set up.'}
      </p>
      <RefreshError error={readRefreshError(slurmSummary, 'Slurm')} className="mt-3" />
    </>
  );
}

const moreOf = (count: number, what: string) =>
  `${countText(count)} more ${what}${count === 1 ? '' : 's'}`;

function ByReason({ reasons, now }: { reasons: readonly Waiting[]; now: number }) {
  const most = reasons[0]!.jobs;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {reasons.slice(0, MOST_REASONS).map(({ name, jobs, oldest }) => (
          <li key={name} className="text-sm">
            <p className="flex items-baseline justify-between gap-3">
              {/* A finger has no hover: the words go under a long name rather than be cut. Three lines
                  at most, for a reason in which Slurm lists nodes. */}
              <span
                className="line-clamp-3 min-w-0 wrap-anywhere"
                title={[name, knownReason(name)?.words].filter(Boolean).join(' ')}
              >
                <span className="font-medium">{name}</span>{' '}
                <span className={`inline-block text-xs ${SOFT}`}>{knownReason(name)?.words}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                <strong>{countText(jobs)}</strong>{' '}
                {oldest !== null && (
                  <span className={`text-xs ${SOFT}`}>up to {formatDuration(now - oldest)}</span>
                )}
              </span>
            </p>
            <span
              aria-hidden
              className="mt-1 block h-1.5 rounded-full bg-gray-200 dark:bg-gray-800"
            >
              <span
                className={`block h-full rounded-full ${colorOf(name)}`}
                style={{ width: `${(jobs / most) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      {reasons.length > MOST_REASONS && (
        <More href="/slurm">{moreOf(reasons.length - MOST_REASONS, 'reason')}</More>
      )}
    </>
  );
}

const sayReasons = (reasons: readonly Waiting[]) =>
  reasons.map(({ name, jobs }) => `${name} ${countText(jobs)}`).join(', ');

function ByPartition({
  partitions,
  reasons,
  now,
}: {
  partitions: readonly QueuePartition[];
  reasons: readonly Waiting[];
  now: number;
}) {
  const head = `pb-2 font-normal ${SOFT}`;
  // Each column is as wide as what it holds, and the bars have the rest.
  const number = 'py-1.5 ps-2.5 text-end whitespace-nowrap tabular-nums';
  return (
    <>
      <table className="w-full text-sm">
        <thead className="text-xs">
          <tr>
            <th scope="col" className={`min-w-14 text-start ${head}`}>
              Partition
            </th>
            <th scope="col" className={`min-w-[3.875rem] ps-2.5 text-end ${head}`}>
              Running
            </th>
            <th scope="col" className={`min-w-[3.875rem] ps-2.5 text-end ${head}`}>
              Waiting
            </th>
            <th scope="col" className={`w-full ps-2.5 text-start ${head}`}>
              Why
            </th>
            <th scope="col" className={`min-w-[4.125rem] ps-2.5 text-end ${head}`}>
              Oldest
            </th>
          </tr>
        </thead>
        <tbody>
          {partitions.slice(0, MOST_PARTITIONS).map((row) => (
            <tr key={row.name}>
              <th scope="row" className="py-1.5 text-start font-normal">
                <span
                  title={row.name}
                  className="block max-w-16 truncate font-mono text-[13px] sm:max-w-32"
                >
                  {row.name || '—'}
                </span>
              </th>
              <td className={number}>{countText(row.running)}</td>
              <td className={`font-semibold ${number}`}>{countText(row.waiting)}</td>
              <td className="py-1.5 ps-2.5">
                {row.waiting > 0 && (
                  <span
                    role="img"
                    aria-label={sayReasons(row.reasons)}
                    title={sayReasons(row.reasons)}
                    className="flex h-2 gap-0.5"
                  >
                    {row.reasons.map(({ name, jobs }) => (
                      <span
                        key={name}
                        className={`basis-0 rounded-xs ${colorOf(name)}`}
                        style={{ flexGrow: jobs }}
                      />
                    ))}
                  </span>
                )}
              </td>
              <td className={number}>
                {row.oldest === null ? '—' : formatDuration(now - row.oldest)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul
        aria-label="Why they wait"
        className={`mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs ${SOFT}`}
      >
        {reasons.slice(0, MOST_REASONS).map(({ name, jobs }) => (
          <li key={name} className="flex max-w-full min-w-0 items-center gap-1.5">
            <span aria-hidden className={`size-2 shrink-0 rounded-xs ${colorOf(name)}`} />
            <span className="line-clamp-3 min-w-0 wrap-anywhere" title={name}>
              {name}
            </span>{' '}
            <strong className="text-(--color-text-primary)">{countText(jobs)}</strong>
          </li>
        ))}
        {reasons.length > MOST_REASONS && (
          <li>{`${countText(reasons.length - MOST_REASONS)} more`}</li>
        )}
      </ul>
      {partitions.length > MOST_PARTITIONS && (
        <More href="/slurm">{moreOf(partitions.length - MOST_PARTITIONS, 'partition')}</More>
      )}
    </>
  );
}

const Slurm = () => <AllOf href="/slurm">Slurm</AllOf>;

function Jobs() {
  const jobs = useSnapshot(knownJobs);
  const read = useSnapshot(selectReads).jobs;
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { forms } = useOverviewChoices();
  const queue = useMemo(() => (jobs === null ? null : queueOf(jobs)), [jobs]);
  // The last jobs stay while slurmrestd gives nothing new, as they were then: some have started since.
  const at = heldError(read, SLURMRESTD) === null ? now : read.asOf!;
  const old = at === now ? null : noFreshDataSince(SLURMRESTD, at, now, timeZone);
  const many =
    queue === null || queue.waiting === 0
      ? 'Jobs that wait'
      : `${countText(queue.waiting)} ${queue.waiting === 1 ? 'job waits' : 'jobs wait'}`;
  const since =
    queue === null || queue.oldest === null
      ? ''
      : `, ${queue.waiting === 1 ? '' : 'the oldest '}for ${formatDuration(at - queue.oldest)}`;
  return (
    <Panel title={TITLE} sub={`${many}${since}`} fill action={<Slurm />}>
      {queue === null ? (
        <NoDataYet waiting={{ read, source: SLURMRESTD }} />
      ) : queue.waiting === 0 ? (
        <EmptyState
          compact
          icon={Hourglass}
          title={old ?? 'No job waits'}
          description={old === null ? undefined : 'No job waited then.'}
        />
      ) : forms.queue === 'reasons' ? (
        <ByReason reasons={queue.reasons} now={at} />
      ) : (
        <ByPartition partitions={queue.partitions} reasons={queue.reasons} now={at} />
      )}
      {queue !== null && queue.waiting > 0 && old !== null && (
        <p className={`mt-2.5 text-xs ${SOFT}`}>{old}.</p>
      )}
      {queue !== null && (
        <RefreshError error={readRefreshError(read, SLURMRESTD)} className="mt-3" />
      )}
    </Panel>
  );
}

export function QueueCard() {
  const hasJobs = useHasTool('slurmrestd');
  const canOpen = usePageAccess()('/slurm') === 'open';
  const { canRead } = useRole();
  if (hasJobs && canRead) return <Jobs />;
  return (
    <Panel title={TITLE} sub="Jobs that wait" fill action={canOpen && <Slurm />}>
      <Totals hasJobs={hasJobs} />
    </Panel>
  );
}
