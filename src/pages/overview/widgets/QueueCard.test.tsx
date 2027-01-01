import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { OptionalTool } from '../../../app/mode';
import type { Role } from '../../../app/role';
import { ToolsContext } from '../../../app/site';
import { firstForms, WIDGET_INFO, type WidgetForms } from '../../../components/widgetLines';
import { ConfigContext, DEFAULT_CONFIG } from '../../../config';
import type { SlurmJob, Snapshot } from '../../../data/model';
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
    const { reads } = makeSnapshot();
    open({ reads: { ...reads, jobs: without } });
    expect(card()).toHaveTextContent('No data yet');
    expect(card()).not.toHaveTextContent('No job waits');
  });

  it.each<[string, Role, OptionalTool[], string, number]>([
    ['a viewer', 'viewer', ['slurmrestd'], 'needs the operator level', 0],
    ['a site without slurmrestd', 'operator', [], 'needs slurmrestd', 1],
    ['a viewer of that site', 'viewer', [], 'needs the operator level', 0],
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

describe('the Slurm queue of the demo', () => {
  // Hosts, then the jobs that wait and the partitions.
  it.each([
    ['small', 20],
    ['medium', 488],
    ['large', 10_000],
  ] as const)('has every job of a %s cluster, of %i hosts', (size, hosts) => {
    const source = createSimulatorSource(createWorld(NOW, DEFAULT_SEED, size));
    const { jobs: all, hosts: known } = source.getSnapshot();
    expect(known).toHaveLength(hosts);
    open({ jobs: all });
    const count = (cell: number) =>
      table().reduce((sum, row) => sum + Number(row[cell]!.replace(/\D/g, '')), 0);
    expect(count(2)).toBe(all.pending.length);
    expect(count(1)).toBe(all.running.length);
    expect(String(sub().textContent).replace(/\s/g, '')).toContain(`${all.pending.length}job`);
  });
});

it('follows the jobs', () => {
  const fake = open();
  act(() => fake.publish(makeSnapshot({ jobs: { running: [], pending: [] } })));
  expect(card()).toHaveTextContent('No job waits');
});
