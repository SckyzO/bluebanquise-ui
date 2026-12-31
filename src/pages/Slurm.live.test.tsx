import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_TOOLS, type OptionalTool } from '../app/mode';
import { LIVE_DEFAULTS, type Config } from '../config';
import type { SlurmHosts, SummaryV1 } from '../data/wire';
import error422 from '../live/fixtures/error-422.json';
import hosts from '../live/fixtures/hosts.json';
import slurmHosts from '../live/fixtures/slurm-hosts.json';
import {
  absent,
  BATCH_JOBS,
  down,
  hang,
  HOSTS,
  json,
  OPERATION_JOBS,
  PROBE_GROUPS,
  RANGE,
  SLURM_HOSTS,
  SLURM_JOBS,
  SUMMARIES,
  summaryNow,
  type Answer,
} from '../live/fixtures/site';
import { READ_TIMEOUT_MS } from '../live/http';
import {
  flat,
  forbidden,
  openLive,
  OUTAGE,
  OUTAGE_TIMEOUT,
  pass,
  PROMETHEUS_DOWN,
  SECOND,
  tileCells,
} from './fixtures/livePage';

// jsdom has no scrollIntoView: Cosmos keeps the selected item in view with it.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  localStorage.clear();
});

const MINUTE = 60 * SECOND;

/** The fixture's site is small, and its page would start with the table: here with the map. */
const WITH_MAP: Config = {
  ...LIVE_DEFAULTS,
  slurm: { ...LIVE_DEFAULTS.slurm, nodesLayout: 'map' },
};
const openMap = (
  answers: Record<string, Answer> = {},
  tools: readonly OptionalTool[] = OPTIONAL_TOOLS
) => openLive('/slurm', answers, 'operator', WITH_MAP, tools);

const main = () => screen.getByRole('main');
const panel = (name: string) => within(main()).getByRole('region', { name });
const TILES = ['In production', 'Out of production', 'CPUs allocated', 'GPUs allocated', 'Jobs'];
/** The tile of a label: as far up as it holds no other. */
function tile(label: string): HTMLElement {
  let node = within(main())
    .getAllByText(label)
    .find((el) => el.closest('h2') === null)!;
  const others = TILES.filter((other) => other !== label);
  const alone = (el: HTMLElement) => others.every((other) => !el.textContent.includes(other));
  while (alone(node.parentElement!)) node = node.parentElement!;
  return node;
}
/** The line under the title. */
const description = () =>
  screen.getByRole('heading', { level: 1, name: 'Slurm' }).parentElement!.textContent;
const PARTITIONS = 'Slurm4 partitions, read every 30 s by the Slurm pack';
/** What only an answer of the Slurm pack can say. */
const ANSWERS =
  /(?<![\d.])0 ?\/ ?0|\d+ partition|Every node is in production|No partition|Drains and resumes/;

/** The nodes are not given: the tiles, the lists and the map say why, and nothing counts them. */
function expectNoNodes(why: string) {
  expect(description()).toBe(`Slurm${why}`);
  for (const label of ['In production', 'Out of production']) {
    expect(tile(label)).toHaveTextContent(`${label}No data yet${why}`);
    expect(tile(label).textContent).not.toMatch(/\d/);
  }
  for (const name of ['Partitions', 'Node map', 'Out of production']) {
    expect(panel(name)).toHaveTextContent(`No data yet${why}`);
    expect(within(panel(name)).queryByRole('table')).toBeNull();
    expect(within(panel(name)).queryByRole('region')).toBeNull();
  }
  expect(tile('CPUs allocated')).toHaveTextContent('50.0 %of the Slurm CPUs');
  expect(main().textContent).not.toMatch(ANSWERS);
}

/** An answer that counts nothing: its data was read at `age` seconds before now. */
const summaryWith =
  (cluster: Partial<SummaryV1['cluster']>, age = 0, hostsToo = true): Answer =>
  () => {
    const summary = summaryNow('slurm');
    const aged = <T extends { as_of: number }>(a: T): T => ({ ...a, as_of: a.as_of - age });
    const all = Object.entries(summary.hosts).map(([name, h]) => [name, aged(h)] as const);
    return json({
      ...aged(summary),
      cluster: { ...summary.cluster, ...cluster },
      hosts: hostsToo ? Object.fromEntries(all) : {},
    });
  };
/** The summary of a pack that has just started: fresh, and it names no host. */
const EMPTY_SUMMARY = summaryWith({ state: 'unknown', text: 'no data yet' }, 0, false);
const NOT_READ_TEXT = 'Slurm not read: sinfo: error: Unable to contact slurm controller';
const unreadSince = (age: number) => summaryWith({ state: 'error', text: NOT_READ_TEXT }, age);
/** What the pack answers until its worker has read Slurm once. */
const NOT_YET = () =>
  json({
    ...(slurmHosts as object),
    hosts: [],
    cpus: {},
    jobs: {},
    as_of: null,
  });

/** What a site has today: a federator with no groups, and no route for the probe groups. */
const TODAY = {
  [HOSTS]: () => json({ hosts: hosts.hosts.map(({ host, group }) => ({ host, group })) }),
  [PROBE_GROUPS]: absent,
};

describe.each([
  ['with the routes BBUI proposes', {}],
  ['as it is today', TODAY],
] as [string, Record<string, Answer>][])('the Slurm page of a live site %s', (_, site) => {
  const open = (answers: Record<string, Answer> = {}) => openMap({ ...site, ...answers });

  it('promises no job on a site that has not set up slurmrestd', async () => {
    await openMap(site, []);
    expect(panel('Jobs')).toHaveTextContent(
      'Not configuredThis card needs slurmrestd, which is not configured on this site.'
    );
    expect(tile('Jobs')).toHaveTextContent(/^JobsNot configured$/);
    expect(tileCells()).toHaveLength(5);
  });

  it('counts no job until slurmrestd has answered, and says why', OUTAGE, async () => {
    const { answers } = await open({ [BATCH_JOBS]: down });
    const expectNoJobs = (why: string) => {
      expect(tile('Jobs')).toHaveTextContent(`JobsNo data yet${why}`);
      expect(panel('Jobs')).toHaveTextContent(`JobsNo data yet${why}`);
      expect(within(panel('Jobs')).queryByRole('table')).toBeNull();
      expect(main()).not.toHaveTextContent(/No running job|\d running|\d pending/);
    };
    expectNoJobs('No answer yet from slurmrestd.');
    await pass(31 * SECOND);
    expectNoJobs('The tool does not answer');
    answers[BATCH_JOBS] = () => json({ jobs: [] });
    await pass(30 * SECOND);
    expect(tile('Jobs')).toHaveTextContent('Jobs0 running0 pending');
    expect(panel('Jobs')).toHaveTextContent('No running jobSlurm runs no job right now.');
  });

  it('says that slurmrestd refuses its jobs, when it never gave them', async () => {
    await open({ [BATCH_JOBS]: forbidden });
    const WHY = 'No data yetYour account cannot read slurmrestd.';
    expect(tile('Jobs')).toHaveTextContent(WHY);
    expect(panel('Jobs')).toHaveTextContent(WHY);
    expect(main()).not.toHaveTextContent('Could not refresh');
  });

  it('keeps the jobs once slurmrestd refuses them, and says that they are old', async () => {
    const { answers } = await open();
    answers[BATCH_JOBS] = forbidden;
    await pass(31 * SECOND);
    expect(
      screen.getByText('Could not refresh: Your account cannot read slurmrestd.')
    ).toBeVisible();
    expect(panel('Jobs')).toHaveTextContent('train_llm');
    expect(tile('Jobs')).toHaveTextContent('Jobs1 running2 pending');
  });

  it(
    'keeps the jobs of a slurmrestd that goes silent, which the banner names',
    OUTAGE,
    async () => {
      const { answers } = await open();
      answers[BATCH_JOBS] = down;
      await pass(2 * MINUTE);
      expect(screen.getByRole('alert')).toHaveTextContent('slurmrestd has not answered');
      expect(main()).not.toHaveTextContent('Could not refresh');
      expect(panel('Jobs')).toHaveTextContent('train_llm');
    }
  );

  it(
    'does not call its data stale on the return to a hidden tab, until Slurm is asked',
    async () => {
      const { answers, hide } = await open();
      act(() => hide(true));
      // In short steps: act takes the many frames of a chart's animation for a loop of updates.
      for (let i = 0; i < 30; i++) await pass(10 * SECOND);
      answers[SUMMARIES.slurm] = hang;
      act(() => hide(false));
      await pass(200);
      expect(tile('In production')).toHaveTextContent('In production3 / 5');
      expect(main()).not.toHaveTextContent('Slurm data is stale');
      await pass(40 * SECOND);
      expect(main()).toHaveTextContent('Slurm data is stale');
    },
    OUTAGE_TIMEOUT
  );

  it('draws the nodes, the figures, the last actions and the jobs', async () => {
    const { asked } = await open();
    expect(description()).toBe(PARTITIONS);
    expect(tile('In production')).toHaveTextContent(
      'In production3 / 50 idle, 0 mixed, 3 allocated'
    );
    expect(tile('Out of production')).toHaveTextContent('Out of production2');
    expect(tile('Out of production')).toHaveTextContent('2 drained0 down');
    expect(tile('CPUs allocated')).toHaveTextContent('50.0 %of the CPUs of 5 Slurm nodes');
    expect(tile('GPUs allocated')).toHaveTextContent('50.0 %of the Slurm GPUs');
    const out = within(panel('Out of production'));
    expect(out.getByRole('row', { name: /c212/ })).toHaveTextContent('[jdoe] DIMM B2 swap');
    expect(
      within(panel('Partitions')).getAllByRole('region', { name: /^Partition / })
    ).toHaveLength(4);
    expect(panel('Last Slurm actions')).toHaveTextContent('c[211-212]');
    expect(panel('Jobs')).toHaveTextContent('1 running and 2 pending, from slurmrestd');
    expect(panel('Jobs')).toHaveTextContent('train_llm');
    expect(tile('Jobs')).toHaveTextContent('Jobs1 running2 pending');
    expect(tileCells()).toHaveLength(5);
    // Nothing that acts.
    expect(screen.queryByRole('button', { name: /^(Drain|Resume.*)$/ })).toBeNull();
    expect(screen.queryByLabelText('Nodes')).toBeNull();
    expect(asked).toContain(SLURM_HOSTS);
    expect(main()).not.toHaveTextContent('Could not refresh');
  });

  it.each([
    ['silent', down, 'No answer yet from Slurm.'],
    ['refused', forbidden, 'Your account cannot read Slurm.'],
  ])('gives no node while Slurm is %s since the opening', async (_, answer, why) => {
    await open({ [SUMMARIES.slurm]: answer });
    expectNoNodes(why);
    expect(panel('Last Slurm actions')).toHaveTextContent(`No data yet${why}`);
    expect(main()).not.toHaveTextContent('Could not refresh');
  });

  it.each([
    ['silent', down, 'No answer yet from Slurm.'],
    ['refused', forbidden, 'Your account cannot read Slurm.'],
  ])('gives no node while the list of nodes is %s', async (_, answer, why) => {
    await open({ [SLURM_HOSTS]: answer });
    expectNoNodes(why);
    // The jobs of the pack did answer.
    expect(panel('Last Slurm actions')).toHaveTextContent('c[211-212]');
  });

  it.each([
    ['silent', down, 'No answer yet from the host list.'],
    ['refused', forbidden, 'Your account cannot read the host list.'],
  ])('gives no node while the host list is %s', async (_, answer, why) => {
    await open({ [HOSTS]: answer });
    expectNoNodes(why);
  });

  it('gives no node while the pack has not read Slurm yet', async () => {
    await open({ [SUMMARIES.slurm]: EMPTY_SUMMARY, [SLURM_HOSTS]: NOT_YET });
    expectNoNodes('No answer yet from Slurm.');
  });

  it('says why the pack could not read Slurm, when it never did', async () => {
    await open({
      [SUMMARIES.slurm]: summaryWith({ state: 'error', text: NOT_READ_TEXT }, 0, false),
      [SLURM_HOSTS]: NOT_YET,
    });
    expectNoNodes(NOT_READ_TEXT);
  });

  it('says that the host list is waited for, whatever the pack says of Slurm', async () => {
    await open({
      [HOSTS]: down,
      [SUMMARIES.slurm]: summaryWith({ state: 'error', text: NOT_READ_TEXT }, 0, false),
    });
    expectNoNodes('No answer yet from the host list.');
    // The banner alone says it.
    const said = within(main()).getAllByText(NOT_READ_TEXT, { exact: false });
    expect(said).toEqual([screen.getByRole('alert')]);
  });

  it('says that the list is refused rather than what the pack said', async () => {
    await open({
      [SUMMARIES.slurm]: summaryWith({ state: 'error', text: NOT_READ_TEXT }, 0, false),
      [SLURM_HOSTS]: forbidden,
    });
    expectNoNodes('Your account cannot read Slurm.');
  });

  it('gives no node from a list read before the summary names one', async () => {
    await open({ [SUMMARIES.slurm]: EMPTY_SUMMARY });
    expectNoNodes('No answer yet from Slurm.');
    expect(main()).not.toHaveTextContent('Not a Slurm node');
    expect(panel('Last Slurm actions')).toHaveTextContent('c[211-212]');
  });

  it.each([
    ['refuses', forbidden, 'Your account cannot read Slurm.'],
    ['is down', down, 'The tool does not answer'],
  ])(
    'gives no node once a restarted pack names none and its list %s',
    OUTAGE,
    async (_, answer, why) => {
      const { answers } = await open();
      Object.assign(answers, { [SUMMARIES.slurm]: EMPTY_SUMMARY, [SLURM_HOSTS]: answer });
      await pass(3 * MINUTE);
      expectNoNodes(why);
      expect(main()).not.toHaveTextContent('Not a Slurm node');
    }
  );

  it('shows what the pack says once its data ages, counts nothing and grays the nodes', async () => {
    const { answers } = await open();
    answers[SUMMARIES.slurm] = unreadSince(5 * 60);
    await pass(31 * SECOND);
    for (const label of ['In production', 'Out of production']) {
      expect(tile(label)).toHaveTextContent(`${label}Stale${NOT_READ_TEXT}`);
      expect(tile(label)).not.toHaveTextContent(/drained|idle/);
      expect(within(tile(label)).getByText('Stale').closest('.text-amber-700')).not.toBeNull();
    }
    expect(tile('CPUs allocated')).toHaveTextContent('of the Slurm CPUs');
    const map = within(panel('Node map'));
    expect(map.getByRole('button', { name: /^c018, / })).toHaveAccessibleName(/^c018, Unknown/);
    const row = within(panel('Out of production')).getByRole('row', { name: /c212/ });
    expect(within(row).getByRole('cell', { name: 'Unknown' })).toBeInTheDocument();
  });

  it('shows what the pack says while its data is still young', async () => {
    await open({ [SUMMARIES.slurm]: unreadSince(10) });
    expect(tile('In production')).toHaveTextContent(`3 / 5${NOT_READ_TEXT}`);
  });

  it('calls no node in production from old data', async () => {
    const allIn: Answer = () => {
      const summary = summaryNow('slurm', {
        c017: { state: 'ok', text: 'idle' },
        c212: { state: 'ok', text: 'idle' },
      });
      const aged = <T extends { as_of: number }>(a: T): T => ({ ...a, as_of: a.as_of - 600 });
      const all = Object.entries(summary.hosts).map(([name, h]) => [name, aged(h)] as const);
      return json({ ...aged(summary), hosts: Object.fromEntries(all) });
    };
    await open({ [SUMMARIES.slurm]: allIn });
    expect(tile('In production')).toHaveTextContent('StaleSlurm data is stale');
    expect(panel('Out of production')).toHaveTextContent('Slurm data is stale');
    expect(main()).not.toHaveTextContent('Every node is in production');
  });

  it.each([
    ['the summary', SUMMARIES.slurm],
    ['the list of nodes', SLURM_HOSTS],
    ['the list of jobs', SLURM_JOBS],
  ])('says that what it shows is old once %s is refused', async (_, url) => {
    const { answers } = await open();
    answers[url] = forbidden;
    await pass(31 * SECOND);
    expect(screen.getByText('Could not refresh: Your account cannot read Slurm.')).toBeVisible();
    expect(screen.queryByText(/has not answered/)).toBeNull();
  });

  it(
    'keeps the nodes and leaves a silence of the pack to the banner, then counts none',
    OUTAGE,
    async () => {
      const { answers } = await open();
      Object.assign(answers, { [SUMMARIES.slurm]: down, [SLURM_HOSTS]: down, [SLURM_JOBS]: down });
      await pass(2 * MINUTE);
      expect(screen.getByRole('alert')).toHaveTextContent('Slurm has not answered');
      expect(main()).not.toHaveTextContent('Could not refresh');
      expect(tile('In production')).toHaveTextContent('StaleSlurm data is stale');
      expect(panel('Last Slurm actions')).toHaveTextContent('c[211-212]');
    }
  );

  it.each([
    ['silent', down, 'No answer yet from Slurm.'],
    ['refused', forbidden, 'Your account cannot read Slurm.'],
  ])('has no action while the jobs are %s, whatever Operation says', async (_, answer, why) => {
    const { asked } = await open({ [SLURM_JOBS]: answer });
    expect(asked).toContain(OPERATION_JOBS);
    expect(panel('Last Slurm actions')).toHaveTextContent(`No data yet${why}`);
    expect(main()).not.toHaveTextContent('Drains and resumes');
    expect(description()).toBe(PARTITIONS);
  });

  it('says that drains and resumes will show, once the jobs have answered with none', async () => {
    await open({ [SLURM_JOBS]: () => json({ jobs: [] }) });
    expect(panel('Last Slurm actions')).toHaveTextContent(
      'Drains and resumes show up here as soon as one is run.'
    );
  });

  it('says which pack lists no partition, and how often it is read', async () => {
    const none = () =>
      json({
        ...(slurmHosts as SlurmHosts),
        hosts: (slurmHosts as SlurmHosts).hosts.map((h) => ({ ...h, partitions: [] })),
      });
    await open({
      [SLURM_HOSTS]: none,
      [SUMMARIES.slurm]: () => json({ ...summaryNow('slurm'), refresh: 120 }),
    });
    expect(description()).toBe('Slurm0 partitions, read every 2 minutes by the Slurm pack');
    expect(panel('Partitions')).toHaveTextContent(
      'No partition in the Slurm dataThe Slurm pack lists no partition for this cluster.'
    );
  });
});

describe('the times of the Slurm server', () => {
  it('reads a drain of another zone at its age', async () => {
    vi.stubEnv('TZ', 'UTC');
    // Noon in Paris, in winter: 11:00 UTC, three hours before now.
    vi.setSystemTime(Date.parse('2026-12-23T14:00:00Z'));
    const list = slurmHosts as SlurmHosts;
    const drained = () =>
      json({
        ...list,
        hosts: list.hosts.map((h) =>
          h.host === 'c212' ? { ...h, reason_time: '2026-12-23T12:00:00' } : h
        ),
      });
    await openLive('/slurm', { [SLURM_HOSTS]: drained }, 'operator', {
      ...WITH_MAP,
      slurm: { ...WITH_MAP.slurm, timeZone: 'Europe/Paris' },
    });
    const row = within(panel('Out of production')).getByRole('row', { name: /c212/ });
    // Since, then For.
    expect(within(row).getByText('11:00')).toBeInTheDocument();
    expect(within(row).getByText('3 h')).toBeInTheDocument();
  });
});

describe('the figures of Prometheus on a live Slurm page', () => {
  const nothing = () => json({ status: 'success', data: { resultType: 'matrix', result: [] } });
  const noGpu: Answer = (query, signal) =>
    query.get('query')!.includes('gpu') ? nothing() : flat(0.5)(query, signal);

  it('gives no figure while Prometheus is down', async () => {
    await openMap(PROMETHEUS_DOWN);
    await pass(40 * SECOND);
    for (const label of ['CPUs allocated', 'GPUs allocated']) {
      expect(tile(label)).toHaveTextContent('No dataThe query failedThe tool does not answer');
      expect(tile(label)).not.toHaveTextContent('%');
    }
    expect(tile('In production')).toHaveTextContent('3 / 5');
  });

  it("gives Prometheus' sentence on the tile of an expression it rejects", async () => {
    const rejected: Answer = (query, signal) =>
      query.get('query')!.includes('gpu') ? json(error422, 422) : flat(0.5)(query, signal);
    await openMap({ [RANGE]: rejected });
    expect(tile('GPUs allocated')).toHaveTextContent(`The query failed${error422.error}`);
    expect(tile('CPUs allocated')).toHaveTextContent('50.0 %');
  });

  it('has no GPU tile on a cluster with no GPU series', async () => {
    await openMap({ [RANGE]: noGpu });
    expect(within(main()).queryByText('GPUs allocated')).toBeNull();
    expect(tile('CPUs allocated')).toHaveTextContent('50.0 %');
  });
});

describe('a tile with no chart, on a live Slurm page', () => {
  /** Rejects the range of the page, or the last 30 s of the headline. */
  const rejecting =
    (rejects: 'range' | 'headline'): Answer =>
    (query, signal) =>
      Number(query.get('end')) - Number(query.get('start')) > 30 === (rejects === 'range')
        ? json(error422, 422)
        : flat(0.5)(query, signal);
  const LABELS = ['CPUs allocated', 'GPUs allocated'];

  it('keeps its figure when the range is rejected', async () => {
    await openMap({ [RANGE]: rejecting('range') });
    for (const label of LABELS) {
      expect(tile(label)).toHaveTextContent('50.0 %');
      expect(tile(label)).not.toHaveTextContent(/No data|query failed/);
    }
  });

  it('says nothing of a range that fails after it answered', async () => {
    const { answers } = await openMap();
    answers[RANGE] = rejecting('range');
    await pass(31 * SECOND);
    for (const label of LABELS) {
      expect(tile(label)).toHaveTextContent('50.0 %');
      expect(tile(label)).not.toHaveTextContent('Could not refresh');
    }
  });

  it.each([
    ['waits for its headline, not for the range', 'headline', true],
    ['does not wait for the range', 'range', false],
  ])('%s', async (_, hangs, busy) => {
    const answer: Answer = (query, signal) =>
      Number(query.get('end')) - Number(query.get('start')) > 30 === (hangs === 'range')
        ? hang(query, signal)
        : flat(0.5)(query, signal);
    // With neither Loki nor slurmrestd, Prometheus has three connections: the two ranges that hang
    // leave one.
    await openMap({ [RANGE]: answer }, []);
    for (const label of LABELS) {
      // The skeleton of a card that loads hides its figure, which stays in the page.
      expect(tile(label).querySelector('[aria-busy="true"]') !== null).toBe(busy);
    }
  });

  // Loki or slurmrestd takes one of the three connections of Prometheus, and two are left.
  describe('on a site with Loki and slurmrestd', () => {
    /** The page, where the ranges of these figures hang. */
    const openedWhere = (hangs: (query: string) => boolean) =>
      openMap({
        [RANGE]: (query, signal) => {
          const isRange = Number(query.get('end')) - Number(query.get('start')) > 30;
          return (isRange && hangs(query.get('query')!) ? hang : flat(0.5))(query, signal);
        },
      });

    it(
      'gives its figure once a range has ended, when both hang',
      async () => {
        await openedWhere(() => true);
        const gpus = () => tile('GPUs allocated');
        // The page has been open for a second.
        for (let ms = SECOND; ms < READ_TIMEOUT_MS; ms += SECOND) {
          expect(gpus().querySelector('[aria-busy="true"]')).not.toBeNull();
          for (const label of LABELS) expect(tile(label)).not.toHaveTextContent('The query failed');
          await pass(SECOND);
        }
        for (let s = 0; s < 40; s++) {
          expect(gpus().querySelector('[aria-busy="true"]')).toBeNull();
          for (const label of LABELS) expect(tile(label)).toHaveTextContent('50.0 %');
          await pass(SECOND);
        }
      },
      OUTAGE_TIMEOUT
    );

    it.each([
      ['CPUs', false],
      ['GPUs', true],
    ])('gives its figure at once when the range of the %s alone hangs', async (_, ofGpus) => {
      await openedWhere((query) => query.includes('gpu') === ofGpus);
      for (const label of LABELS) {
        expect(tile(label).querySelector('[aria-busy="true"]')).toBeNull();
        expect(tile(label)).toHaveTextContent('50.0 %');
      }
    });
  });

  it('says that its query failed when the headline is rejected', async () => {
    await openMap({ [RANGE]: rejecting('headline') });
    for (const label of LABELS) {
      expect(tile(label)).toHaveTextContent(`No dataThe query failed${error422.error}`);
    }
  });

  it('says that there is no sample now', async () => {
    const stopped: Answer = (query, signal) =>
      Number(query.get('end')) - Number(query.get('start')) > 30
        ? flat(0.5)(query, signal)
        : json({ status: 'success', data: { resultType: 'matrix', result: [] } });
    await openMap({ [RANGE]: stopped });
    for (const label of LABELS) expect(tile(label)).toHaveTextContent(`${label}—No sample now`);
  });
});

describe('the table of a small live site', () => {
  const rows = () =>
    within(within(panel('Nodes')).getByRole('table', { name: 'Slurm nodes' }))
      .getAllByRole('row')
      .slice(1);
  const states = () => rows().map((r) => within(r).getAllByRole('cell')[1]!.textContent);

  it('lists the nodes with why they are out, and has no action nor form', async () => {
    await openLive('/slurm');
    expect(screen.getByRole('radio', { name: 'Table' })).toBeChecked();
    const drained = rows().find((r) => r.textContent.startsWith('c212'))!;
    expect(drained).toHaveTextContent(/Drained/);
    expect(within(drained).getAllByRole('cell')[4]).toHaveTextContent('DIMM');
    expect(within(main()).queryByRole('button', { name: /^(Drain|Resume)/ })).toBeNull();
    expect(within(main()).queryByRole('textbox', { name: 'Nodes' })).toBeNull();
  });

  it('says why there is no node while Slurm is silent since the opening', async () => {
    await openLive('/slurm', { [SUMMARIES.slurm]: down });
    expect(panel('Nodes')).toHaveTextContent(/No data yet/);
    expect(within(panel('Nodes')).queryByRole('table')).toBeNull();
  });

  it('calls no node in production once Slurm has gone quiet', OUTAGE, async () => {
    const { answers } = await openLive('/slurm');
    expect(states()).not.toContain('Unknown');
    answers[SUMMARIES.slurm] = hang;
    answers[SLURM_HOSTS] = hang;
    await pass(10 * MINUTE);
    expect(new Set(states())).toEqual(new Set(['Unknown']));
    expect(panel('Nodes')).toHaveTextContent('Slurm data is stale.');
    expect(main()).not.toHaveTextContent('Every node is in production');
  });
});
