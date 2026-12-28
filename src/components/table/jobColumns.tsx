// The Slurm jobs in a table: the columns that the Slurm page, a host's Jobs section and its Jobs card
// share, and the two lines of a job's card on a phone.
import type { ColumnDef } from '@sckyzo/cosmos-react';
import type { SlurmJob } from '../../data/model';
import { NodesetError, expand } from '../../data/nodeset';
import type { AppTableProps } from './AppTable';
import { Cut, Duration, Moment, NodeSet, Nothing } from './cells';

// The jobs of each snapshot are new objects, whose sets are those of the one before: a set is read
// once. The sets of the jobs that have ended go when there are many.
const MOST_SETS = 5000;
const read = new Map<string, readonly string[] | null>();

/** The nodes of a job, or null for a set that does not read. */
function nodesOf({ nodes: set }: SlurmJob): readonly string[] | null {
  let nodes = read.get(set);
  if (nodes === undefined) {
    try {
      nodes = set === '' ? [] : expand(set);
    } catch (e) {
      if (!(e instanceof NodesetError)) throw e;
      nodes = null;
    }
    if (read.size >= MOST_SETS) read.clear();
    read.set(set, nodes);
  }
  return nodes;
}

function nodeSet(job: SlurmJob) {
  const nodes = nodesOf(job);
  return nodes === null ? (
    <Cut text={job.nodes} className="font-mono" />
  ) : (
    <NodeSet hosts={nodes} />
  );
}

const reasonOf = (job: SlurmJob) =>
  job.reason === '' ? <Nothing word="unknown" /> : <Cut text={job.reason} />;

const since = (at: number | null, now: number) => (at === null ? null : now - at);

/** Ascending, the shortest first, whatever the time it is. */
const shortestFirst = (at: number | null) => (at === null ? null : -at);

// Each as wide as what it shows, and, where the window has less room, as its header. A moment has
// room for its day and, in the wide ones, for the "UTC" of who reads the times so.
const WIDTHS = {
  id: ['6.875rem', '6.5rem'],
  name: ['12.5rem', '9rem'],
  user: ['8.75rem', '6.75rem'],
  account: ['8.75rem', '6.75rem'],
  partition: ['8.75rem', '8.25rem'],
  cpus: ['6.25rem', '5.5rem'],
  moment: ['9.25rem', '7.75rem'],
  duration: ['7.5rem', '6.625rem'],
} as const;

type Kind = 'running' | 'pending' | 'host';

/**
 * `running` and `pending`: the two lists of the Slurm page. `host`: the running jobs of one host,
 * with their account. Every column has a width but the last, which takes the rest. `tight`: for a
 * window that the wide columns would make the table scroll sideways in.
 */
export function jobColumns(kind: Kind, now: number, tight = false): ColumnDef<SlurmJob>[] {
  const widthOf = (column: keyof typeof WIDTHS) => WIDTHS[column][tight ? 1 : 0];
  const text = (
    key: 'name' | 'user' | 'account' | 'partition',
    label: string,
    more?: Partial<ColumnDef<SlurmJob>>
  ): ColumnDef<SlurmJob> => ({
    key,
    label,
    width: widthOf(key),
    render: (j) => <Cut text={j[key]} />,
    sortable: true,
    sortValue: (j) => j[key],
    ...more,
  });
  const filter = (key: 'user' | 'partition') => ({
    filterable: true,
    filterValue: (j: SlurmJob) => j[key],
  });
  const moment = (key: 'start' | 'submit', label: string): ColumnDef<SlurmJob> => ({
    key,
    label,
    width: widthOf('moment'),
    align: 'end',
    render: (j) => <Moment at={j[key]} now={now} />,
    sortable: true,
    sortValue: (j) => j[key],
  });
  const duration = (
    key: string,
    label: string,
    of: (j: SlurmJob) => number | null
  ): ColumnDef<SlurmJob> => ({
    key,
    label,
    width: widthOf('duration'),
    align: 'end',
    render: (j) => <Duration ms={since(of(j), now)} />,
    sortable: true,
    sortValue: (j) => shortestFirst(of(j)),
  });
  return [
    {
      key: 'id',
      label: 'Job',
      width: widthOf('id'),
      render: (j) => <Cut text={String(j.id)} className="font-mono" />,
      sortable: true,
      sortValue: (j) => j.id,
      searchValue: (j) => String(j.id),
    },
    text('name', 'Name', {
      render: (j) => <Cut text={j.name} className="font-medium" />,
      searchValue: (j) => j.name,
    }),
    text('user', 'User', filter('user')),
    ...(kind === 'host' ? [text('account', 'Account')] : []),
    text('partition', 'Partition', {
      ...filter('partition'),
      // Left to its filter: a search is for a job, a user or a node.
      searchValue: () => '',
    }),
    {
      key: 'cpus',
      label: 'CPUs',
      width: widthOf('cpus'),
      align: 'end',
      render: (j) => j.cpus ?? <Nothing word="unknown" />,
      sortable: true,
      sortValue: (j) => j.cpus,
    },
    ...(kind === 'pending'
      ? [
          moment('submit', 'Submitted'),
          duration('waiting', 'For', (j) => j.submit),
          {
            key: 'reason',
            label: 'Reason',
            minWidth: '8rem',
            render: reasonOf,
            sortable: true,
            sortValue: (j: SlurmJob) => j.reason || null,
          },
        ]
      : [
          moment('start', 'Started'),
          duration('runtime', 'Runtime', (j) => j.start),
          {
            key: 'nodes',
            label: 'Nodes',
            minWidth: '8rem',
            render: nodeSet,
            sortable: true,
            sortValue: (j: SlurmJob) => j.nodes || null,
            // Any node of the set finds the job, and so does the set as Slurm writes it.
            searchValue: (j: SlurmJob) => [j.nodes, ...(nodesOf(j) ?? [])].join('\n'),
          },
        ]),
  ];
}

/**
 * A job on a phone: its name and how long it has run, or waited, then its user, its partition and
 * its nodes, or why it waits. Slurm may give a pending job the start it plans.
 */
export function jobPhone(kind: Kind, now: number): NonNullable<AppTableProps<SlurmJob>['phone']> {
  const pending = kind === 'pending';
  return (j) => ({
    first: (
      <>
        <Cut text={j.name} className="font-medium" />
        <span>
          <Duration ms={since(pending ? j.submit : j.start, now)} />
        </span>
      </>
    ),
    second: (
      <span className="flex min-w-0 whitespace-pre">
        <span className="shrink-0">{`${j.user} · ${j.partition} · `}</span>
        {pending ? reasonOf(j) : nodeSet(j)}
      </span>
    ),
  });
}
