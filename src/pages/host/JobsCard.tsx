import { EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { Briefcase } from 'lucide-react';
import { formatWhen, useTimeZone } from '../../app/time';
import { JobId } from '../../components/JobId';
import type { SlurmJob } from '../../data/model';
import { CardMeta, OverviewCard } from './OverviewCard';
import { dataAt, isStale, noFreshData, type PackInput } from './production';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

const SHOWN = 3;

/**
 * Why no job runs on the host, past that none does; undefined when there is no more to say. With no
 * fresh Slurm data it gives no last state: it says so, as the State card does.
 */
function whyNoJob(input: PackInput, when: (t: number) => string): string | undefined {
  const { slurm } = input.detail.host;
  if (isStale(input, 'slurm')) return noFreshData('slurm', dataAt(input, 'slurm'), when);
  if (slurm === null) return 'Not a Slurm node: no job runs here.';
  if (slurm === 'drain') return 'It is drained: no new job starts.';
  return undefined;
}

/** The empty state of the Jobs tab: no job runs on the host, and why. */
export function NoJobs({ input, now }: { input: PackInput; now: number }) {
  const timeZone = useTimeZone();
  return (
    <EmptyState
      compact
      icon={Briefcase}
      title={`No job runs on ${input.detail.host.name}.`}
      description={whyNoJob(input, (t) => formatWhen(t, now, timeZone))}
    />
  );
}

/**
 * The same in the Jobs card, as one line of text, as the mockup has it: "No job: c017 is drained.",
 * else the Jobs tab's words.
 */
function NoJobLine({ input, now }: { input: PackInput; now: number }) {
  const timeZone = useTimeZone();
  const { name, slurm } = input.detail.host;
  const why = whyNoJob(input, (t) => formatWhen(t, now, timeZone));
  const text =
    !isStale(input, 'slurm') && slurm === 'drain'
      ? `No job: ${name} is drained.`
      : why === undefined
        ? `No job runs on ${name}.`
        : `No job runs on ${name}. ${why.endsWith('.') ? why : `${why}.`}`;
  return <p className="text-sm text-(--color-text-secondary)">{text}</p>;
}

/** The running Slurm jobs of the node, the three newest, with the link to the Jobs tab. */
export function JobsCard({
  input,
  jobs,
  now,
  onTab,
}: {
  input: PackInput;
  /** The running jobs on the host, newest start first (`createJobsOn`). */
  jobs: SlurmJob[];
  now: number;
  onTab: (tab: HostTab) => void;
}) {
  const action = (
    <TabLink tab="jobs" onTab={onTab}>
      Jobs tab
    </TabLink>
  );
  if (jobs.length === 0) {
    return (
      <OverviewCard title="Jobs" action={action} fill>
        <NoJobLine input={input} now={now} />
      </OverviewCard>
    );
  }
  return (
    <OverviewCard
      title="Jobs"
      meta={<CardMeta>Running on this node</CardMeta>}
      action={action}
      fill
    >
      <ul className="space-y-1 text-sm">
        {jobs.slice(0, SHOWN).map((job) => (
          <li key={job.id}>
            <JobId id={job.id} /> {job.name}, {job.user}
            {job.start !== null && (
              <>
                , <RelativeTime value={job.start} now={now} />
              </>
            )}
          </li>
        ))}
      </ul>
    </OverviewCard>
  );
}
