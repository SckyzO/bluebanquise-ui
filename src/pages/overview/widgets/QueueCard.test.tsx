import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { OptionalTool } from '../../../app/mode';
import type { Role } from '../../../app/role';
import { ToolsContext } from '../../../app/site';
import { firstForms, WIDGET_INFO, type WidgetForms } from '../../../components/widgetLines';
import { ConfigContext, DEFAULT_CONFIG } from '../../../config';
import type { ReadFailure, SlurmJob, Snapshot } from '../../../data/model';
import { createSimulatorSource } from '../../../sim';
import { createWorld, DEFAULT_SEED } from '../../../sim/world';
import { makeSnapshot, NOW } from '../../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { OverviewChoicesProvider } from '../overviewChoices';
import { QueueCard } from './QueueCard';

beforeEach(() => localStorage.clear());

const MIN = 60_000;
/** `count` jobs, submitted `min` minutes ago. */
const jobs = (count: number, partition: string, reason = '', min: number | null = null) =>
  Array.from({ length: count }, (_, id): SlurmJob => ({
    ...{ id, name: 'train', user: 'jdoe', account: 'ml', nodes: '', cpus: 1, start: null },
    ...{ partition, reason, submit: min === null ? null : NOW - min * MIN },
  }));
const QUEUE = {
  running: [...jobs(86, 'cpu'), ...jobs(32, 'gpu')],
  pending: [
    ...jobs(14, 'cpu', 'Priority', 117),
    ...jobs(12, 'cpu', 'QOSMaxCpuPerUserLimit', 80),
    ...jobs(10, 'cpu', 'Resources', 50),
    ...jobs(6, 'gpu', 'Priority', 105),
    ...jobs(1, 'gpu', 'Resources', 20),
  ],
};
const without = { asOf: null, failure: null };
/** Silent for the second time. */
const failure: ReadFailure = {
  ...{ kind: 'down', message: 'slurmrestd does not answer.', since: NOW - 10 * MIN },
  ...{ count: 2, refusedLogin: false },
};
/** A read that went well 10 minutes ago, then failed. */
const failed = (over: Partial<ReadFailure> = {}) => ({
  asOf: NOW - 10 * MIN,
  failure: { ...failure, ...over },
});
const { reads, sources } = makeSnapshot();

function open(
  over: Partial<Snapshot> = { jobs: QUEUE },
  {
    form = 'partitions',
    role = 'operator',
    tools = ['slurmrestd'],
  }: { form?: WidgetForms['queue']; role?: Role; tools?: readonly OptionalTool[] } = {}
) {
  const overview = {
    ...DEFAULT_CONFIG.overview,
    forms: { ...firstForms(WIDGET_INFO), queue: form },
  };
  const fake = fakeSource(makeSnapshot(over));
  render(
    <ConfigContext value={{ config: { ...DEFAULT_CONFIG, overview }, warning: null }}>
      <ToolsContext value={new Set(tools)}>
        <OverviewChoicesProvider>
          <QueueCard />
        </OverviewChoicesProvider>
      </ToolsContext>
    </ConfigContext>,
    { wrapper: nowWrapper(fake.source, role) }
  );
  return fake;
}
const card = () => screen.getByRole('region', { name: 'Slurm queue' });
const sub = () => within(card()).getByRole('heading').closest('div')!.parentElement!.lastChild!;
const table = () =>
  within(card())
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.children].map((cell) => cell.textContent));
const list = () =>
  within(card())
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('the Slurm queue by partition', () => {
  it('has the jobs of each, why they wait and the oldest', () => {
    open();
    expect(sub()).toHaveTextContent('43 jobs wait, the oldest for 1 h 57');
    expect(table()).toEqual([
      ['cpu', '86', '36', '', '1 h 57'],
      ['gpu', '32', '7', '', '1 h 45'],
    ]);
    const bars = within(card()).getAllByRole('img');
    expect(bars.map((bar) => bar.getAttribute('aria-label'))).toEqual([
      'Priority 14, QOSMaxCpuPerUserLimit 12, Resources 10',
      'Priority 6, Resources 1',
    ]);
    expect(list()).toEqual(['Priority 20', 'QOSMaxCpuPerUserLimit 12', 'Resources 11']);
    expect(within(card()).getByRole('link', { name: /^Slurm/ })).toHaveAttribute('href', '/slurm');
  });

  it('has five at most, then says how many more there are', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    open({
      jobs: { running: [], pending: names.flatMap((name, i) => jobs(9 - i, name, 'Priority')) },
    });
    expect(table().map(([name]) => name)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(within(card()).getByRole('link', { name: '2 more partitions' })).toHaveAttribute(
      'href',
      '/slurm'
    );
    // No time of submission: no oldest either.
    expect(table()[0]!.at(-1)).toBe('—');
    expect(sub()).toHaveTextContent(/^42 jobs wait$/);
  });

  it('has a partition where nothing waits, with no bar', () => {
    open({ jobs: { running: jobs(3, 'viz'), pending: jobs(1, 'cpu', 'Resources', 3) } });
    expect(table()).toEqual([
      ['cpu', '0', '1', '', '3 min'],
      ['viz', '3', '0', '', '—'],
    ]);
    expect(within(card()).getAllByRole('img')).toHaveLength(1);
    expect(sub()).toHaveTextContent('1 job waits, for 3 min');
  });
});

it('starts each bar with the reason most of its jobs wait for', () => {
  const pending = [
    ...jobs(5, 'cpu', 'Priority'),
    ...jobs(3, 'gpu', 'Resources'),
    ...jobs(1, 'gpu', 'Priority'),
  ];
  open({ jobs: { running: [], pending } });
  const bars = within(card()).getAllByRole('img');
  expect(bars.map((bar) => bar.getAttribute('aria-label'))).toEqual([
    'Priority 5',
    'Resources 3, Priority 1',
  ]);
});

it('has a row for the jobs whose partition Slurm does not give', () => {
  open({ jobs: { running: [], pending: jobs(2, '', 'Priority', 3) } });
  expect(table()).toEqual([['—', '0', '2', '', '3 min']]);
});

describe('the Slurm queue by reason', () => {
  const form = 'reasons';

  it('has the jobs of each and for how long, with words for the common ones', () => {
    open(undefined, { form });
    expect(list()).toEqual([
      'Priority behind other jobs20 up to 1 h 57',
      'QOSMaxCpuPerUserLimit the user is at their limit12 up to 1 h 20',
      'Resources no free node of that size11 up to 50 min',
    ]);
    expect(within(card()).queryByRole('table')).toBeNull();
    // Cut on a narrow card, the words are still there to read.
    expect(within(card()).getByTitle('Priority behind other jobs')).toBeVisible();
  });

  it('has four at most, and any other as Slurm gives it, in gray', () => {
    const names = ['BeginTime', 'Licenses', 'constructor', 'Dependency', 'Reservation'];
    open(
      { jobs: { running: [], pending: names.flatMap((name, i) => jobs(9 - i, 'cpu', name)) } },
      { form }
    );
    expect(list()).toEqual([
      'BeginTime starts later9 ',
      'Licenses 8 ',
      'constructor 7 ',
      'Dependency 6 ',
    ]);
    expect(card().querySelectorAll('.bg-gray-400')).toHaveLength(4);
    expect(within(card()).getByRole('link', { name: '1 more reason' })).toBeVisible();
  });
});

describe('the Slurm queue with less to say', () => {
  it.each(['partitions', 'reasons'] as const)('says that no job waits, by %s', (form) => {
    open({ jobs: { running: jobs(3, 'cpu'), pending: [] } }, { form });
    expect(card()).toHaveTextContent('No job waits');
  });

  it('waits for the first answer, and never says that no job waits before it', () => {
    open({ reads: { ...reads, jobs: without } });
    expect(card()).toHaveTextContent('No data yet');
    expect(card()).not.toHaveTextContent('No job waits');
  });

  it.each<[string, Role, OptionalTool[], string, number]>([
    ['a viewer', 'viewer', ['slurmrestd'], 'needs the operator level', 0],
    ['a site without slurmrestd', 'operator', [], 'needs slurmrestd', 1],
    ['a viewer of that site', 'viewer', [], 'needs slurmrestd', 0],
  ])('gives the totals and why there is no more to %s', (_, role, tools, why, links) => {
    open({ jobs: QUEUE, jobCounts: { running: 1346, pending: 2400 } }, { role, tools });
    const [waiting, running] = within(card()).getAllByRole('definition');
    expect(waiting!.textContent!.replace(/\D/g, '')).toBe('2400');
    expect(running!.textContent!.replace(/\D/g, '')).toBe('1346');
    expect(card()).toHaveTextContent(why);
    expect(card()).not.toHaveTextContent('Priority');
    expect(within(card()).queryAllByRole('link')).toHaveLength(links);
  });

  it('says it when Slurm does not count its jobs', () => {
    open({ jobCounts: null }, { role: 'viewer' });
    expect(card()).toHaveTextContent('Slurm does not count its jobs');
  });
});

describe('the Slurm queue while slurmrestd gives nothing new', () => {
  const old = 'slurmrestd has no fresh data since 08:50 UTC';

  it('says why it has no job before the first answer', () => {
    open({ reads: { ...reads, jobs: { asOf: null, failure } } });
    expect(card()).toHaveTextContent('No data yetslurmrestd does not answer.');
    expect(sub()).toHaveTextContent(/^Jobs that wait$/);
  });

  it.each([
    ['is silent', {}],
    ['refuses', { kind: 'refused', count: 1 }],
  ] as const)('never says that no job waits when it %s after an empty queue', (_, over) => {
    open({ jobs: { running: [], pending: [] }, reads: { ...reads, jobs: failed(over) } });
    expect(card()).not.toHaveTextContent('No job waits');
    expect(card()).toHaveTextContent(`${old}No job waited then.`);
  });

  it.each(['partitions', 'reasons'] as const)(
    'gives the last jobs by %s, as they were then, and since when',
    (form) => {
      open({ jobs: QUEUE, reads: { ...reads, jobs: failed() } }, { form });
      expect(sub()).toHaveTextContent('43 jobs wait, the oldest for 1 h 47');
      expect(card()).toHaveTextContent('1 h 47');
      expect(card()).not.toHaveTextContent('1 h 57');
      expect(card()).toHaveTextContent(`${old}.`);
    }
  );

  it('says that it refuses, under the last jobs', () => {
    open({ jobs: QUEUE, reads: { ...reads, jobs: failed({ kind: 'refused', count: 1 }) } });
    expect(card()).toHaveTextContent('Your account cannot read slurmrestd.');
    expect(table()).toHaveLength(2);
  });

  it('takes one silence for an accident', () => {
    open({
      jobs: { running: [], pending: [] },
      reads: { ...reads, jobs: failed({ count: 1 }) },
    });
    expect(card()).toHaveTextContent('No job waits');
  });
});

describe('the totals of Slurm', () => {
  const jobCounts = { running: 1346, pending: 2400 };
  const totals = () => within(card()).queryAllByRole('definition');
  const viewer = { role: 'viewer' } as const;

  it('are there for a viewer of a live site, where the list of the nodes is not read', () => {
    open({ reads: { ...reads, slurmHosts: without, jobs: without }, jobCounts }, viewer);
    expect(totals()).toHaveLength(2);
  });

  it('wait for the summary of Slurm', () => {
    open({ reads: { ...reads, slurmSummary: without }, jobCounts: null }, viewer);
    expect(card()).toHaveTextContent('No data yetNo answer yet from Slurm.');
  });

  it('are not given as those of now once Slurm is silent', () => {
    const slurm = { ...sources.slurm, asOf: NOW - 10 * MIN };
    open({ sources: { ...sources, slurm }, jobCounts }, viewer);
    expect(totals()).toHaveLength(0);
    expect(card()).toHaveTextContent('Slurm has no fresh data since 08:50 UTC');
  });

  it('say why the pack cannot read Slurm', () => {
    const text = 'Slurm not read: squeue failed';
    open({ sources: { ...sources, slurm: { ...sources.slurm, text } }, jobCounts: null }, viewer);
    expect(card()).toHaveTextContent(`No data${text}`);
  });

  it('say that Slurm refuses, beside the last ones', () => {
    const slurmSummary = { ...failed({ kind: 'refused', count: 1 }), asOf: NOW };
    open({ reads: { ...reads, slurmSummary }, jobCounts }, viewer);
    expect(totals()).toHaveLength(2);
    expect(card()).toHaveTextContent('Your account cannot read Slurm.');
  });
});

describe('the Slurm queue of the demo', () => {
  // The large cluster takes two seconds to make, and twice as long on a runner of GitHub.
  it.each([
    ['small', 20],
    ['medium', 488],
    ['large', 10_000],
  ] as const)(
    'has every job of a %s cluster, of %i hosts',
    (size, hosts) => {
      const source = createSimulatorSource(createWorld(NOW, DEFAULT_SEED, size));
      const { jobs: all, hosts: known } = source.getSnapshot();
      expect(known).toHaveLength(hosts);
      open({ jobs: all });
      const count = (cell: number) =>
        table().reduce((sum, row) => sum + Number(row[cell]!.replace(/\D/g, '')), 0);
      expect(count(2)).toBe(all.pending.length);
      expect(count(1)).toBe(all.running.length);
      expect(String(sub().textContent).replace(/\s/g, '')).toContain(`${all.pending.length}job`);
    },
    20_000
  );
});

it('follows the jobs', () => {
  const fake = open();
  act(() => fake.publish(makeSnapshot({ jobs: { running: [], pending: [] } })));
  expect(card()).toHaveTextContent('No job waits');
});
