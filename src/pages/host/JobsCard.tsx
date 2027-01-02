import { EmptyState, type ColumnDef } from '@sckyzo/cosmos-react';
import { Briefcase } from 'lucide-react';
import { useMemo } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { NoDataYet } from '../../components/NoDataYet';
import { RefreshError } from '../../components/RefreshError';
import { AppTable } from '../../components/table/AppTable';
import { jobColumns, jobPhone } from '../../components/table/jobColumns';
import type { ReadState, SlurmJob } from '../../data/model';
import { SLURMRESTD } from '../../data/noData';
import {
  dataAt,
  isStale,
  noFreshData,
  saysDraining,
  type HostDetailInput,
} from '../../data/production';
import { readRefreshError } from '../../data/refreshError';
import { SLURM_LOOKS } from '../../data/slurmLooks';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

const SHOWN = 3;

// The columns of the card and their widths: what each holds, and Name what is left. The shared
// widths, made for a page, do not fit a card.
const WIDTHS = new Map([
  ['id', '6rem'],
  ['name', undefined],
  ['user', '6rem'],
  ['partition', '6rem'],
  ['cpus', '4rem'],
  ['runtime', '5.5rem'],
]);

// A narrow card is 460 px wide on a laptop of 1280 px. It has no room for the six columns: it leaves
// out the partition, which the Jobs section has.
const NARROW_WIDTHS = new Map([...WIDTHS, ['id', '5.5rem'], ['user', '5.5rem']]);
NARROW_WIDTHS.delete('partition');

/** Three rows need no sort and no filter. */
const cardColumns = (now: number, widths: typeof WIDTHS): ColumnDef<SlurmJob>[] =>
  jobColumns('running', now)
    .filter(({ key }) => widths.has(key))
    .map(({ key, label, align, render }) => ({
      key,
      label,
      align,
      render,
      width: widths.get(key),
      minWidth: '6rem',
    }));

const idOf = (j: SlurmJob) => j.id;

/**
 * Why no job runs on the host, past that none does; undefined when there is no more to say. With no
 * fresh Slurm data it gives no last state: it says so, as the Slurm tile does.
 */
function whyNoJob(input: HostDetailInput, when: (t: number) => string): string | undefined {
  const { slurm } = input.detail.host;
  if (isStale(input, 'slurm')) return noFreshData('slurm', dataAt(input, 'slurm'), when);
  if (slurm === null) return 'Not a Slurm node: no job runs here.';
  if (saysDraining(input)) return 'It is draining: no new job starts.';
  if (slurm === 'drain') return 'It is drained: no new job starts.';
  if (slurm === 'resuming') return `${SLURM_LOOKS.resuming.text}.`;
  return undefined;
}

/** The empty state of the Jobs section: no job runs on the host, or none is listed, and why. */
export function NoJobs({ input, now }: { input: HostDetailInput; now: number }) {
  const timeZone = useTimeZone();
  const { name } = input.detail.host;
  return (
    <EmptyState
      compact
      icon={Briefcase}
      title={saysDraining(input) ? `No job listed on ${name}.` : `No job runs on ${name}.`}
      description={whyNoJob(input, (t) => formatWhen(t, now, timeZone))}
    />
  );
}

/**
 * The same in the Jobs card, as one line of text: a line of its own for a node draining or drained,
 * else the Jobs section's words.
 */
function NoJobLine({ input, now }: { input: HostDetailInput; now: number }) {
  const timeZone = useTimeZone();
  const { name, slurm } = input.detail.host;
  const why = whyNoJob(input, (t) => formatWhen(t, now, timeZone));
  const text = saysDraining(input)
    ? `No job listed: ${name} is draining, no new job starts.`
    : !isStale(input, 'slurm') && slurm === 'drain'
      ? `No job: ${name} is drained, Slurm sends it none.`
      : why === undefined
        ? `No job runs on ${name}.`
        : `No job runs on ${name}. ${why.endsWith('.') ? why : `${why}.`}`;
  return <EmptyState inline title={text} />;
}

/** The running Slurm jobs of the node, the three newest, with the link to the Jobs section. */
export function JobsCard({
  input,
  jobs,
  read,
  now,
  isNarrow = false,
}: {
  input: HostDetailInput;
  /** The running jobs on the host, newest start first (`createJobsOn`). */
  jobs: SlurmJob[];
  /** The read that gives `jobs`. */
  read: ReadState;
  now: number;
  /** In a column too narrow for every column of the table. */
  isNarrow?: boolean;
}) {
  const { name } = input.detail.host;
  const rows = useMemo(() => jobs.slice(0, SHOWN), [jobs]);
  const columns = useMemo(
    () => cardColumns(now, isNarrow ? NARROW_WIDTHS : WIDTHS),
    [now, isNarrow]
  );
  const phone = useMemo(() => jobPhone('host', now), [now]);
  const action = <SectionLink section="jobs">Jobs</SectionLink>;
  const old = <RefreshError error={readRefreshError(read, SLURMRESTD)} className="mb-1" />;
  if (jobs.length === 0) {
    return (
      <OverviewCard title="Jobs" icon={SECTION_ICONS.jobs} action={action}>
        {old}
        {read.asOf === null ? (
          <NoDataYet waiting={{ read, source: SLURMRESTD }} />
        ) : (
          <NoJobLine input={input} now={now} />
        )}
      </OverviewCard>
    );
  }
  return (
    <OverviewCard
      title="Jobs"
      icon={SECTION_ICONS.jobs}
      meta={<CardMeta>{`running on ${name}`}</CardMeta>}
      action={action}
    >
      {old}
      <AppTable
        place="card"
        aria-label={`Jobs on ${name}`}
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={idOf}
      />
    </OverviewCard>
  );
}
