import { DataTable, EmptyState, type ColumnDef } from '@sckyzo/cosmos-react';
import { Briefcase } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { JobId } from '../../components/JobId';
import { formatDuration } from '../operations/age';
import type { SlurmJob } from '../../data/model';
import { CardMeta, OverviewCard } from './OverviewCard';
import { dataAt, isStale, noFreshData, type PackInput } from './production';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

const SHOWN = 3;

/**
 * A text cell of the table is fixed-width: a longer value ends in an ellipsis, and the whole of it
 * is the title, so it never spills into the next cell.
 */
function Clipped({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <span className="block min-w-0 truncate" title={text}>
      {children ?? text}
    </span>
  );
}

/**
 * Why no job runs on the host, past that none does; undefined when there is no more to say. With no
 * fresh Slurm data it gives no last state: it says so, as the Slurm tile does.
 */
function whyNoJob(input: PackInput, when: (t: number) => string): string | undefined {
  const { slurm } = input.detail.host;
  if (isStale(input, 'slurm')) return noFreshData('slurm', dataAt(input, 'slurm'), when);
  if (slurm === null) return 'Not a Slurm node: no job runs here.';
  if (slurm === 'drain') return 'It is drained: no new job starts.';
  return undefined;
}

/** The empty state of the Jobs section: no job runs on the host, and why. */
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
 * else the Jobs section's words.
 */
function NoJobLine({ input, now }: { input: PackInput; now: number }) {
  const timeZone = useTimeZone();
  const { name, slurm } = input.detail.host;
  const why = whyNoJob(input, (t) => formatWhen(t, now, timeZone));
  const text =
    !isStale(input, 'slurm') && slurm === 'drain'
      ? `No job: ${name} is drained, Slurm sends it none.`
      : why === undefined
        ? `No job runs on ${name}.`
        : `No job runs on ${name}. ${why.endsWith('.') ? why : `${why}.`}`;
  return <p className="text-sm text-(--color-text-secondary)">{text}</p>;
}

/** The running Slurm jobs of the node, the three newest, with the link to the Jobs section. */
export function JobsCard({
  input,
  jobs,
  now,
}: {
  input: PackInput;
  /** The running jobs on the host, newest start first (`createJobsOn`). */
  jobs: SlurmJob[];
  now: number;
}) {
  const { name } = input.detail.host;
  const rows = useMemo(() => jobs.slice(0, SHOWN), [jobs]);
  // Cosmos gives a column 8 rem at least, and the widest `minWidth` to all the columns without a
  // width: six would need 768 px, more than the card has at 2560 px or on a laptop. A length in
  // `width` is kept as it is, so each column takes what its content needs.
  const columns = useMemo<ColumnDef<SlurmJob>[]>(
    () => [
      {
        key: 'id',
        label: 'Job',
        width: '6rem',
        render: (j) => (
          <Clipped text={String(j.id)}>
            <JobId id={j.id} />
          </Clipped>
        ),
      },
      { key: 'name', label: 'Name', width: '7rem', render: (j) => <Clipped text={j.name} /> },
      { key: 'user', label: 'User', width: '5rem', render: (j) => <Clipped text={j.user} /> },
      {
        key: 'partition',
        label: 'Partition',
        width: '6rem',
        render: (j) => <Clipped text={j.partition} />,
      },
      { key: 'cpus', label: 'Cores', width: '4rem', align: 'end', render: (j) => j.cpus ?? '—' },
      {
        key: 'runtime',
        label: 'Runtime',
        width: '5rem',
        align: 'end',
        render: (j) => (j.start === null ? '—' : formatDuration(now - j.start)),
      },
    ],
    [now]
  );
  const action = <SectionLink section="jobs">Jobs</SectionLink>;
  if (jobs.length === 0) {
    return (
      <OverviewCard title="Jobs" icon={SECTION_ICONS.jobs} action={action} fill>
        <NoJobLine input={input} now={now} />
      </OverviewCard>
    );
  }
  return (
    <OverviewCard
      title="Jobs"
      icon={SECTION_ICONS.jobs}
      meta={<CardMeta>{`running on ${name}`}</CardMeta>}
      action={action}
      fill
    >
      <DataTable
        aria-label={`Jobs on ${name}`}
        rows={rows}
        columns={columns}
        rowKey={(j) => j.id}
        density="compact"
        pagination={false}
        card={false}
      />
    </OverviewCard>
  );
}
