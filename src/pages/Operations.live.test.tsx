import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_TOOLS, type OptionalTool } from '../app/mode';
import { newsWindow } from '../components/news/fixtures/news';
import { LIVE_DEFAULTS } from '../config';
import { parseMatchers } from '../data/matchers';
import type { SlurmHosts, SupervisionHostDetail } from '../data/wire';
import hosts from '../live/fixtures/hosts.json';
import {
  absent,
  ALERTS,
  amAlert,
  BATCH_JOBS,
  down,
  hang,
  hostDetail,
  HOSTS,
  json,
  PROBE_GROUPS,
  routesOf,
  SLURM_HOSTS,
  SUMMARIES,
  summaryNow,
  SUPERVISION_HOSTS,
  supervisionList,
  type Answer,
} from '../live/fixtures/site';
import slurmHosts from '../live/fixtures/slurm-hosts.json';
import { API, BOARD, JOURNAL, THREAD } from '../live/fixtures/store';
import { setWindowWidth } from '../test-window';
import {
  ALERTMANAGER_DOWN,
  forbidden,
  maintenances,
  oldPass,
  openLive,
  OUTAGE,
  OUTAGE_TIMEOUT,
  PACKS_DOWN,
  pass,
  SECOND,
} from './fixtures/livePage';

// jsdom has no scrollIntoView, which Cosmos calls.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.useRealTimers();
  localStorage.clear();
});

const MINUTE = 60 * SECOND;
/** No connection: `down` is a proxy that answers for the store. */
const noAnswer: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const BOTH = ['operator', 'viewer'] as const;
type Reader = (typeof BOTH)[number];

const main = () => screen.getByRole('main');
const table = () => screen.getByRole('table', { name: 'Items' });
const headers = () =>
  within(table())
    .getAllByRole('columnheader')
    .map((h) => h.textContent);
/** The words of the cell of a row, by its column. */
type Row = Record<'Stage' | 'What' | 'Nodes' | 'Age' | 'Who' | 'Last update' | 'Action', string>;
const rows = (): Row[] => {
  const names = headers();
  return within(table())
    .getAllByRole('row')
    .slice(1)
    .map(
      (row) =>
        Object.fromEntries(
          [...row.querySelectorAll('th, td')].map((cell, i) => [names[i], cell.textContent])
        ) as Row
    );
};
/** The row that holds a host. */
const rowOf = (host: string) => rows().find((row) => row.Nodes?.includes(host));
/** The node set of each row, without the rack that may name it. */
const nodes = () => rows().map((row) => row.Nodes.split(' ')[0]);
const stages = () => within(screen.getByRole('group', { name: 'Stages' })).getAllByRole('button');
const stage = (name: string) => stages().find((s) => s.textContent.startsWith(name))!;
const tabs = () => screen.queryAllByRole('tab').map((t) => t.textContent.replace(/\d+$/, ''));
const notices = () =>
  within(main())
    .queryAllByText(/are left out|shown as unknown|has no fresh data/)
    .map((el) => el.textContent);
/** The requests to the routes of one host of Supervision. */
const ofHosts = (asked: string[]) => asked.filter((p) => p.startsWith(`${SUPERVISION_HOSTS}/`));

/** The answers of a site as it is today: no groups in the host list, and no `/config`. */
const TODAY: Record<string, Answer> = {
  [HOSTS]: () => json({ hosts: hosts.hosts.map(({ host, group }) => ({ host, group })) }),
  [PROBE_GROUPS]: absent,
  ...Object.fromEntries(hosts.hosts.map(({ host }) => [routesOf(host).config, absent])),
};
const BY_JDOE = { [routesOf('c212').detail]: () => json(hostDetail('c212', 'jdoe')) };

const ok = { state: 'ok', text: 'ok' } as const;
const idle = { state: 'ok', text: 'idle' } as const;
/** A site where nothing is wrong. */
const QUIET: Record<string, Answer> = {
  [ALERTS]: () => json([]),
  [SUMMARIES.supervision]: () => json(summaryNow('supervision', { c017: ok, c212: ok, c330: ok })),
  [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle, c212: idle })),
};

/** c018 drained by alice, and nothing else of it. */
const DRAINED: Record<string, Answer> = {
  [ALERTS]: () => json([]),
  [SUMMARIES.slurm]: () =>
    json(summaryNow('slurm', { c018: { state: 'maintenance', text: 'drained: [alice] IB link' } })),
  [SLURM_HOSTS]: () => {
    const list = slurmHosts as SlurmHosts;
    const drained = {
      slurm_state: 'drained',
      reason: '[alice] IB link',
      reason_time: '2026-12-23T08:00:00',
    };
    return json({
      ...list,
      hosts: list.hosts.map((h) => (h.host === 'c018' ? { ...h, ...drained } : h)),
    });
  },
};

/** c018 drained, and nothing else on the site. */
const ONE_DRAIN: Record<string, Answer> = {
  ...QUIET,
  ...DRAINED,
  [SUMMARIES.slurm]: () => {
    const drained = { state: 'maintenance', text: 'drained: [alice] IB link' } as const;
    return json(summaryNow('slurm', { c017: idle, c212: idle, c018: drained }));
  },
};

describe.each([
  ['with the routes BBUI proposes', true],
  ['as it is today', false],
])('Now on a live site, %s', (_, proposed) => {
  const open = async (
    path = '/operations',
    answers: Record<string, Answer> = {},
    role: Reader = 'operator',
    config = LIVE_DEFAULTS,
    tools: readonly OptionalTool[] = OPTIONAL_TOOLS
  ) => {
    const first = { ...(proposed ? {} : TODAY), ...BY_JDOE, ...answers };
    const site = await openLive(path, first, role, config, tools);
    // The hosts in maintenance are asked for once the summary has named them.
    await pass(SECOND);
    return site;
  };

  it.each(BOTH)('lists what needs a person, as %s', async (role) => {
    await open('/operations', {}, role);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Operations');
    expect(main()).toHaveTextContent(`Cluster, 6 hosts. You are jdoe (${role}).`);
    expect(nodes()).toEqual(['c018', 'c017', 'c330', 'c212']);
    expect(headers()).toEqual(['Stage', 'Nodes', 'Age', 'What', 'Who', 'Last update', 'Action']);
    expect(rowOf('c017')!.What).toBe(
      'ErrorKernel errors (dmesg)Also: HostSystemLoadHigh (1), Slurm drained (1)'
    );
    // The one host of its rack, where the site gives the racks: no whole rack.
    expect(rowOf('c330')!.What).toBe('ErrorBMC answers (bmc)');
    // A failed check has no time of its own.
    expect(rowOf('c330')!.Age).toBe('—unknown');
    expect(stages().map((s) => s.textContent)).toEqual([
      expect.stringMatching(/^Detected33 nodes, oldest 3 h 55 \(c018\)$/),
      'Assigned00 nodes',
      expect.stringMatching(/^In maintenance11 node$/),
    ]);
    expect(notices()).toEqual([]);
    expect(main()).toHaveTextContent('1 firing alert is not about a host: Alerts');
  });

  it.each(BOTH)(
    'has what the store gives, and nothing of the plans nor of Back, as %s',
    async (role) => {
      await open('/operations', {}, role);
      expect(tabs()).toEqual(['Now', 'Journal']);
      expect(within(newsWindow()).getByRole('button', { name: 'Mark as seen' })).toBeVisible();
      expect(rows().map(({ Nodes, Who }) => [Nodes.split(' ')[0], Who])).toEqual([
        ['c018', 'unassigned'],
        ['c017', 'unassigned'],
        ['c330', 'unassigned'],
        ['c212', expect.stringMatching(role === 'viewer' ? /^—/ : /started by jdoe$/)],
      ]);
      expect(screen.getByRole('option', { name: 'Unassigned (4)' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Group by person' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add a note' })).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Plan a maintenance' })).toBeNull();
      expect(document.body).not.toHaveTextContent(/Demo(?!Host)|Planned|Back today|in production/);
    }
  );

  it('groups by cause, by person, or by rack where the site has racks', async () => {
    await open();
    expect(
      within(screen.getByRole('combobox', { name: 'Group by' }))
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Group by cause', 'Group by person', ...(proposed ? ['Group by rack'] : [])]);
  });

  it.each(['tab=planned', 'stage=back'])('opens on everything from ?%s', async (query) => {
    await open(`/operations?${query}`);
    expect(nodes()).toEqual(['c018', 'c017', 'c330', 'c212']);
    expect(tabs()).toEqual(['Now', 'Journal']);
    expect(stages().every((s) => s.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Show all stages' })).toBeNull();
  });

  it.each([
    ['stage=taken', ['c330']],
    ['who=mine', ['c330']],
    ['who=unclaimed', ['c018', 'c017', 'c212']],
  ])('lists from ?%s what the claims say', async (query, listed) => {
    const { source, router } = await open();
    await act(() => source.store.claim(['c330'], 'jdoe', false));
    await act(() => router.navigate(`/operations?${query}`));
    expect(nodes()).toEqual(listed);
  });

  it('keeps ?stage=maintenance and ?q=', async () => {
    const { router } = await open('/operations?stage=maintenance');
    expect(nodes()).toEqual(['c212']);
    await act(() => router.navigate('/operations?q=c33'));
    expect(nodes()).toEqual(['c330']);
    await act(() => router.navigate('/operations?q=nothing'));
    expect(main()).toHaveTextContent('Nothing for these filters');
  });

  it('dates a failed check from the events of its node, for an operator', async () => {
    const events = [
      { kind: 'Error', message: 'Failed: check_bmc', number: 1, time: '2026-12-23T07:00:00+00:00' },
    ];
    const answers = { [routesOf('c330').events]: () => json({ events }) };
    const { asked } = await open('/operations', answers);
    expect(rowOf('c330')!.Age).toBe('3 h');
    expect(ofHosts(asked).filter((path) => path.includes('/c330'))).toEqual([
      routesOf('c330').events,
    ]);
  });

  it.each([
    ['its summary', { [SUMMARIES.supervision]: forbidden }],
    ['everything', { [SUMMARIES.supervision]: forbidden, [SUPERVISION_HOSTS]: forbidden }],
  ])('asks nothing about a node while Supervision refuses %s', OUTAGE, async (_, refusals) => {
    const { answers, asked } = await open('/operations', refusals);
    for (let i = 0; i < 6; i++) await pass(10 * SECOND);
    expect(asked).toContain(SUMMARIES.supervision);
    expect(ofHosts(asked)).toEqual([]);
    // Once it answers, the nodes in error are read.
    answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    for (let i = 0; i < 6; i++) await pass(10 * SECOND);
    expect(ofHosts(asked)).toContain(routesOf('c330').events);
  });

  it(
    'dates a failed check with no event from when the store was first told of it',
    OUTAGE,
    async () => {
      await open();
      await pass(10 * SECOND);
      expect(rowOf('c330')!.Age).toBe('<1 min');
      await pass(5 * MINUTE);
      expect(rowOf('c330')!.Age).toBe('5 min');
    }
  );

  it('dates a failed check from the alerts of its host for a viewer, else not, and asks nothing', async () => {
    const { asked } = await open('/operations', {}, 'viewer');
    expect(rowOf('c330')!.Age).toBe('—unknown');
    expect(rowOf('c017')).toMatchObject({
      What: expect.stringContaining('Kernel errors (dmesg)'),
      Age: expect.stringMatching(/^\d/),
    });
    expect(ofHosts(asked)).toEqual([]);
  });

  describe('a host in maintenance', () => {
    it('says who started it, why, since when and its next step', async () => {
      const { router } = await open('/operations', {
        [routesOf('c212').detail]: () => json(hostDetail('c212', 'mlefevre')),
      });
      const row = rowOf('c212')!;
      // Not "mlefevre" alone: nobody has said 'Assign to me'.
      expect(row).toMatchObject({
        Stage: 'Maintenance',
        Who: expect.stringMatching(/started by mlefevre$/),
      });
      expect(row.What).toContain('why');
      expect(row.Age).toBe('30 min');
      expect(row['Last update']).toBe('step 2 of 6: Write down what was done');
      // The to-do card has the same one.
      await act(() => router.navigate('/hosts/c212/logs'));
      await pass(SECOND);
      expect(document.querySelector('[data-next-line]')).toHaveTextContent('Step 2: ');
    });

    it('says "you" to assigned to who', async () => {
      const { source } = await open();
      expect(rowOf('c212')!.Who).toMatch(/started by jdoe$/);
      await act(() => source.store.claim(['c212'], 'jdoe', false));
      expect(rowOf('c212')!.Who).toMatch(/you$/);
    });

    it('says no more than that to a viewer, and asks nothing of it', OUTAGE, async () => {
      const { asked } = await open('/operations', {}, 'viewer');
      await pass(6 * MINUTE);
      expect(rowOf('c212')).toMatchObject({
        What: expect.stringMatching(/^MaintenanceIn maintenance/),
        Age: '—unknown',
        Who: expect.stringMatching(/^—/),
        'Last update': expect.stringMatching(/^—/),
      });
      expect(ofHosts(asked)).toEqual([]);
    });

    it('has a dash until its details come', OUTAGE, async () => {
      const { answers } = await open('/operations', { [routesOf('c212').detail]: hang });
      expect(rowOf('c212')).toMatchObject({
        Who: expect.stringMatching(/^—/),
        'Last update': expect.stringMatching(/^—/),
      });
      answers[routesOf('c212').detail] = BY_JDOE[routesOf('c212').detail]!;
      await pass(5 * MINUTE);
      expect(rowOf('c212')!.Who).toMatch(/started by jdoe$/);
    });

    it(
      'says when its details are old, on its row and in its panel',
      async () => {
        const { answers, router } = await open('/operations');
        const SAID = 'Could not refresh: The tool does not answer';
        expect(main()).not.toHaveTextContent('Could not refresh');
        answers[routesOf('c212').detail] = down;
        // Read every five minutes: the failure counts from the second in a row.
        for (let i = 0; i < 36; i++) await pass(10 * SECOND);
        expect(rowOf('c212')!.What).toContain(SAID);
        expect(rowOf('c212')!.Who).toMatch(/started by jdoe$/);
        expect(rowOf('c017')!.What).not.toContain('Could not refresh');
        await act(() => router.navigate('/operations?issue=c212'));
        expect(screen.getByRole('dialog')).toHaveTextContent(SAID);
        answers[routesOf('c212').detail] = BY_JDOE[routesOf('c212').detail]!;
        for (let i = 0; i < 31; i++) await pass(10 * SECOND);
        expect(document.body).not.toHaveTextContent('Could not refresh');
      },
      OUTAGE_TIMEOUT
    );

    it(
      'names the nodes of its row whose details are old, when others are not',
      async () => {
        const by = { c212: 'jdoe', c401: 'jdoe' };
        const { answers } = await open('/operations?stage=maintenance', maintenances(by));
        answers[routesOf('c401').detail] = down;
        for (let i = 0; i < 36; i++) await pass(10 * SECOND);
        expect(rowOf('c[212,401]')!.What).toContain(
          'Could not refresh: c401: The tool does not answer'
        );
      },
      OUTAGE_TIMEOUT
    );

    it('has no time when Supervision gives none', async () => {
      const detail = hostDetail('c212', 'alice');
      const untimed = { ...detail, maintenance: { ...detail.maintenance, since: null } };
      await open('/operations', { [routesOf('c212').detail]: () => json(untimed) });
      expect(rowOf('c212')).toMatchObject({
        Age: '—unknown',
        Who: expect.stringMatching(/alice$/),
      });
    });

    it('is grouped by who started it, and why', async () => {
      const by = { c212: 'jdoe', c401: 'jdoe', c402: 'alice' };
      const { asked } = await open('/operations?stage=maintenance', maintenances(by));
      expect(rows().map(({ Nodes, Who }) => [Nodes, Who.replace(/^[A-Z]/, '')])).toEqual([
        ['c[212,401] (2)', 'started by jdoe'],
        ['c402', 'started by alice'],
      ]);
      expect(rowOf('c[212,401]')!['Last update']).toBe('0 of 2 ready to finish');
      const ofThree = ofHosts(asked).filter((path) => /\/(c212|c401|c402)(\/|$)/.test(path));
      expect(new Set(ofThree).size).toBe(6);
    });

    it('is ready to finish once a note is written, the probes pass and the error is acknowledged', async () => {
      const failed = hostDetail('c212', 'jdoe');
      const passed: SupervisionHostDetail = {
        ...failed,
        summary: { ...failed.summary, failed: [], latched: false },
        probes: failed.probes && {
          ...failed.probes,
          failed: [],
          probes: Object.fromEntries(
            Object.entries(failed.probes.probes).map(([id, p]) => [id, { ...p, error: false }])
          ),
        },
      };
      const { source } = await open('/operations', {
        [routesOf('c212').detail]: () => json(passed),
      });
      expect(rowOf('c212')!['Last update']).toBe('step 2 of 6: Write down what was done');
      await act(() => source.store.addNote(['c212'], 'New DIMM', 'jdoe'));
      await pass(SECOND);
      expect(rowOf('c212')!['Last update']).toBe('step 5 of 6: End maintenance');
      expect(stage('In maintenance')).toHaveTextContent('1 node, 1 ready to finish');
    });

    it('never has the who of the maintenance before', OUTAGE, async () => {
      const { answers, asked } = await open('/operations?stage=maintenance');
      expect(rowOf('c212')!.Who).toMatch(/started by jdoe$/);
      const { detail } = routesOf('c212');
      const inMaintenance = answers[SUMMARIES.supervision]!;
      answers[SUMMARIES.supervision] = () => json(summaryNow('supervision', { c212: ok }));
      await pass(MINUTE);
      expect(main()).toHaveTextContent('Nothing for these filters');
      const before = ofHosts(asked).length;
      answers[SUMMARIES.supervision] = inMaintenance;
      answers[detail] = async () => {
        await new Promise((resolve) => setTimeout(resolve, 5 * SECOND));
        return json(hostDetail('c212', 'alice'));
      };
      const said = new Set<string>();
      for (let s = 0; s < 40; s++) {
        await pass(SECOND);
        const row = rowOf('c212');
        if (row) said.add([row.Who, row.Age, row['Last update'].slice(0, 6)].join());
      }
      expect([...said]).toEqual([
        expect.stringMatching(/^—.*,—unknown,—/),
        expect.stringMatching(/^Astarted by alice,31 min,step 2$/),
      ]);
      expect(ofHosts(asked).slice(before)).toEqual([detail, routesOf('c212').events]);
    });

    it(
      'is never by who started the one before, for a reader who comes from its page',
      async () => {
        const { detail, events } = routesOf('c212');
        const { answers, router } = await open('/hosts/c212');
        const inMaintenance = answers[SUMMARIES.supervision]!;
        Object.assign(answers, { [detail]: down, [events]: down });
        answers[SUMMARIES.supervision] = () => json(summaryNow('supervision', { c212: ok }));
        // In short steps: act takes the many frames of a chart's animation for a loop of updates.
        for (let i = 0; i < 6; i++) await pass(10 * SECOND);
        answers[SUMMARIES.supervision] = inMaintenance;
        for (let i = 0; i < 6; i++) await pass(10 * SECOND);
        expect(main()).toHaveTextContent('Could not refresh');
        answers[detail] = async () => {
          await new Promise((resolve) => setTimeout(resolve, 5 * SECOND));
          return json(hostDetail('c212', 'alice'));
        };
        await act(() => router.navigate('/operations'));
        const said = new Set<string>();
        for (let i = 0; i < 100; i++) {
          said.add(rowOf('c212')!.Who);
          await pass(100);
        }
        expect([...said]).toEqual([expect.stringMatching(/^—/), 'Astarted by alice']);
      },
      OUTAGE_TIMEOUT
    );

    it('stays while the worker of Supervision is stuck, and its notice says no other', async () => {
      const by = { c212: 'jdoe', c401: 'jdoe', c402: 'alice' };
      const site = maintenances(by);
      await open('/operations', {
        ...site,
        [SUMMARIES.supervision]: oldPass(site[SUMMARIES.supervision]),
      });
      expect(rows().map(({ Nodes }) => Nodes)).toContain('c[212,401] (2)');
      expect(stage('In maintenance')).toHaveTextContent('In maintenance23 nodes');
      expect(rowOf('c330')).toBeUndefined();
      expect(notices()).toEqual([
        expect.stringMatching(
          /^Supervision has no fresh data since .*: its old checks and maintenances are left out\.$/
        ),
      ]);
    });

    it('names an error under it by the check of its own events', async () => {
      // Latched, with no check failing now: only its events say which it was.
      await open('/operations', {
        [SUPERVISION_HOSTS]: () => json(supervisionList({ c212: { latched: true } })),
      });
      expect(rowOf('c212')!.What).toBe(
        'MaintenancewhyAlso: Kernel errors (1), DemoHostDown (1), Slurm drained (1)'
      );
    });
  });

  it('names the alert that says that a host is down once, whatever its names', async () => {
    const hostDown = parseMatchers('alertname=~"HostInstanceDown|DemoHostDown"')!;
    const config = { ...LIVE_DEFAULTS, alerts: { ...LIVE_DEFAULTS.alerts, hostDown } };
    const alerts = [
      amAlert('HostInstanceDown', { host: 'c017' }),
      amAlert('DemoHostDown', { host: 'c017' }),
      amAlert('DemoHostDown', { host: 'c018' }),
    ];
    await open('/operations', { ...QUIET, [ALERTS]: () => json(alerts) }, 'operator', config);
    expect(rows().map(({ Nodes, What }) => [Nodes, What])).toEqual([
      // Both of the hosts of rack r01, where the site gives the racks.
      proposed
        ? ['c[017-018] (2, r01)', 'CriticalRack r01 is down']
        : ['c[017-018] (2)', 'CriticalNode down'],
    ]);
  });

  describe('a drain', () => {
    it('says why, and that assigned to unassigned', async () => {
      await open('/operations', DRAINED);
      expect(rowOf('c018')!.What).toBe('DrainedSlurm: drained, IB link');
      expect(rowOf('c018')!.Who).toBe('unassigned');
      expect(rowOf('c018')!['Last update']).toBe('2 h ago: "IB link"');
    });

    it('says only that to a viewer', async () => {
      await open('/operations', DRAINED, 'viewer');
      expect(rowOf('c018')).toMatchObject({
        What: 'DrainedSlurm: drained',
        'Last update': expect.stringMatching(/^—/),
      });
      expect(main()).not.toHaveTextContent(/alice|IB link/);
    });
  });

  describe('with no row', () => {
    it.each(BOTH)('says that there is nothing to handle, as %s', async (role) => {
      await open('/operations', QUIET, role);
      expect(main()).toHaveTextContent('Nothing to handle');
      expect(stage('Detected')).toHaveTextContent('Detected00 nodes');
    });

    it.each([
      ['Alertmanager', { ...QUIET, [ALERTS]: hang }],
      ['Supervision', { ...QUIET, [SUMMARIES.supervision]: hang }],
      ['Slurm', { ...QUIET, [SUMMARIES.slurm]: hang }],
      ['the host list', { ...QUIET, [HOSTS]: hang }],
      ['the host list', { [HOSTS]: hang, [ALERTS]: hang, ...PACKS_DOWN }],
    ])('waits for %s', async (source, answers) => {
      await open('/operations', answers);
      expect(main()).toHaveTextContent(`No data yet from ${source}No answer yet from ${source}.`);
      expect(main()).not.toHaveTextContent('Nothing to handle');
      // No zero, but where all that would count has answered.
      expect(stage('Detected')).toHaveTextContent(`Detected—No answer yet from ${source}.`);
      const settled = source === 'Alertmanager' || source === 'Slurm';
      expect(stage('In maintenance')).toHaveTextContent(
        settled ? 'In maintenance00 nodes' : `In maintenance—No answer yet from ${source}.`
      );
    });

    it('waits for no pack that is not installed', async () => {
      const none = { [SUMMARIES.supervision]: absent, [SUMMARIES.slurm]: absent };
      await open('/operations', { ...QUIET, ...none, [SUMMARIES.operation]: absent });
      expect(main()).toHaveTextContent('Nothing to handle');
      expect(notices()).toEqual([]);
    });

    it.each([
      ['Slurm', ONE_DRAIN, { [SUMMARIES.slurm]: down }, false],
      [
        'Supervision',
        QUIET,
        { [SUMMARIES.supervision]: oldPass(QUIET[SUMMARIES.supervision]) },
        true,
      ],
      ['Alertmanager', QUIET, ALERTMANAGER_DOWN, false],
    ])(
      'does not take a quiet %s for a site with nothing wrong',
      OUTAGE,
      async (source, first, then, both) => {
        const { answers } = await open('/operations', first);
        Object.assign(answers, then);
        await pass(130 * SECOND);
        expect(rows().map(({ Stage }) => Stage)).toEqual([
          expect.stringMatching(
            new RegExp(`^${source} has no fresh data since [^:]+:\\d\\d[^:]*$`)
          ),
        ]);
        expect(main()).not.toHaveTextContent('Nothing to handle');
        const none = `—${source} data is stale`;
        expect(stage('Detected')).toHaveTextContent(`Detected${none}`);
        expect(stage('In maintenance')).toHaveTextContent(
          both ? `In maintenance${none}` : 'In maintenance00 nodes'
        );
        // Nor when a stage that does not need the source is picked.
        fireEvent.click(stage('In maintenance'));
        expect(main()).not.toHaveTextContent('Nothing to handle');
      }
    );

    it('says why the source gives nothing', async () => {
      await open('/operations', { ...QUIET, [ALERTS]: forbidden });
      expect(main()).toHaveTextContent(
        'No data yet from AlertmanagerYour account cannot read Alertmanager.'
      );
      expect(notices()).toEqual([
        'Your account cannot read Alertmanager: alerts are left out until it answers.',
      ]);
    });
  });

  describe('the journal', () => {
    const journal = () => screen.getByRole('tabpanel', { name: 'Journal' });
    const openJournal = async (role: Reader) => {
      const site = await open('/operations', {}, role);
      site.store.as({ user: 'alice', role: 'operator' }).addNote(['c017'], 'Fan to swap');
      await act(() => site.router.navigate('/operations?tab=journal'));
      await pass(SECOND);
      return site;
    };

    it('has what the store kept, for an operator', async () => {
      const { asked } = await openJournal('operator');
      const entry = within(journal())
        .getAllByRole('row')
        .find((row) => row.textContent.includes('Fan to swap'));
      expect(entry).toHaveTextContent('c017');
      expect(entry).toHaveTextContent('alice');
      expect(asked).toContain(JOURNAL);
    });

    it.each([
      [
        'with Loki',
        OPTIONAL_TOOLS,
        "What was done through BBUI. Commands run from a shell are in the packs' AUDIT lines, on Logs.",
      ],
      ['without Loki', [], 'What was done through BBUI.'],
    ] as const)('sends to Logs for the commands of a shell %s', async (_, tools, said) => {
      await open('/operations?tab=journal', {}, 'operator', LIVE_DEFAULTS, tools);
      expect(within(journal()).getByLabelText('Search the journal')).toHaveAccessibleDescription(
        said
      );
    });

    it('keeps its rows when the store fails after a write, says why, and has the new one once it answers', async () => {
      const site = await openJournal('operator');
      expect(journal()).not.toHaveTextContent('Could not refresh');
      site.answers[JOURNAL] = noAnswer;
      site.store.as({ user: 'alice', role: 'operator' }).addNote(['c212'], 'Disk to swap');
      await pass(12 * SECOND);
      expect(journal()).toHaveTextContent('Fan to swap');
      expect(journal()).not.toHaveTextContent('Disk to swap');
      // Above the rows, and once: the table does not say it too.
      expect(within(journal()).getByText(/does not answer/)).toHaveTextContent(
        /^Could not refresh: BBUI does not answer\.$/
      );
      delete site.answers[JOURNAL];
      await pass(30 * SECOND);
      expect(journal()).toHaveTextContent('Disk to swap');
      expect(journal()).toHaveTextContent('Fan to swap');
      expect(journal()).not.toHaveTextContent('Could not refresh');
    });

    it('has the error in the place of its rows when the store never gave any', async () => {
      const site = await open('/operations', { [JOURNAL]: noAnswer });
      await act(() => site.router.navigate('/operations?tab=journal'));
      await pass(SECOND);
      expect(within(journal()).getByText(/does not answer/)).toHaveTextContent(
        /^BBUI does not answer\.$/
      );
    });

    it(
      'is not read in a hidden tab, though its window slides, and once on the return',
      OUTAGE,
      async () => {
        const site = await openJournal('operator');
        // The first-seen times are in the store by then: nothing moves its revision any more.
        await pass(25 * SECOND);
        const requests = () => site.asked.filter((path) => path === JOURNAL).length;
        const tab = vi.spyOn(document, 'visibilityState', 'get');
        const show = async (state: DocumentVisibilityState) => {
          tab.mockReturnValue(state);
          // The source hears of it before the page, as it does in the app.
          act(() => site.hide(state === 'hidden'));
          act(() => void document.dispatchEvent(new Event('visibilitychange')));
          await pass(SECOND);
        };
        const before = requests();
        await show('hidden');
        await pass(5 * MINUTE);
        expect(requests()).toBe(before);
        await show('visible');
        expect(requests()).toBe(before + 1);
        expect(journal()).toHaveTextContent('Fan to swap');
        tab.mockRestore();
      }
    );

    it('is locked for a viewer, with no request', async () => {
      const { asked } = await openJournal('viewer');
      expect(journal()).toHaveTextContent('The journal is locked');
      expect(journal()).not.toHaveTextContent('Fan to swap');
      expect(asked).not.toContain(JOURNAL);
    });
  });

  describe("before BBUI's store has answered", () => {
    it.each(BOTH)(
      'names nobody, and says that nobody is known to be on it, as %s',
      OUTAGE,
      async (role) => {
        const { answers } = await open('/operations', { [BOARD]: hang }, role);
        expect(nodes()).toEqual(['c018', 'c017', 'c330', 'c212']);
        expect(main()).not.toHaveTextContent('unassigned');
        expect(rowOf('c018')!.Who).toMatch(/^—/);
        expect(stage('Assigned')).toHaveTextContent("Assigned—No answer yet from BBUI's store.");
        // The last visit is not known: nothing says what is new.
        expect(screen.queryByRole('region', { name: /visit|24 hours/ })).toBeNull();
        delete answers[BOARD];
        await pass(MINUTE);
        expect(rowOf('c018')!.Who).toBe('unassigned');
        expect(stage('Assigned')).toHaveTextContent('Assigned00 nodes');
      }
    );

    it('says in the panel of a row that who is on it is not known', async () => {
      await open('/operations?issue=c017', { [BOARD]: hang });
      expect(screen.getByRole('dialog')).toHaveTextContent('Kernel errors (dmesg)');
      expect(screen.getByRole('dialog')).not.toHaveTextContent('unassigned');
    });
  });

  it('says nothing of the hosts before the host list has answered', async () => {
    await open('/operations', { [HOSTS]: hang });
    expect(main()).toHaveTextContent('Cluster. You are jdoe (operator).');
    expect(main()).not.toHaveTextContent('not about a host');
  });

  it('counts the alert of a machine that the site does not have with those about no host', async () => {
    const alerts = [amAlert('DiskFull', { host: 'zz9' }), amAlert('Watchdog', {})];
    await open('/operations', { [ALERTS]: () => json(alerts) });
    expect(main()).toHaveTextContent('2 firing alerts are not about a host: Alerts');
    expect(main()).not.toHaveTextContent('zz9');
  });

  describe('its notices', () => {
    it('say which source has not answered yet', async () => {
      await open('/operations', { ...ALERTMANAGER_DOWN, ...PACKS_DOWN });
      expect(notices()).toEqual([
        'Supervision has not answered yet: checks and maintenances are left out until it answers.',
        'Operation has not answered yet: power is shown as unknown.',
        'Slurm has not answered yet: drains and downs are left out until it answers.',
        'Alertmanager has not answered yet: alerts are left out until it answers.',
      ]);
    });

    it('wait for a Slurm that has not read its nodes yet', async () => {
      await open('/operations', {
        [SUMMARIES.slurm]: () => json({ ...summaryNow('slurm'), hosts: {} }),
      });
      expect(notices()).toEqual([
        'Slurm has not answered yet: drains and downs are left out until it answers.',
      ]);
    });

    it('have one sentence for a pack that goes silent, once its data is old', OUTAGE, async () => {
      const { answers } = await open();
      answers[SUMMARIES.slurm] = down;
      // Two failures: the general state does without it, and Now keeps what it said.
      await pass(62 * SECOND);
      expect(notices()).toEqual([]);
      expect(rowOf('c017')!.What).toContain('Slurm drained (1)');
      await pass(60 * SECOND);
      expect(notices()).toEqual([
        expect.stringMatching(
          /^Slurm has no fresh data since .*: drains and downs are left out until it answers\.$/
        ),
      ]);
      expect(rowOf('c017')!.What).not.toContain('Slurm drained');
    });

    it('do not call out the alerts that a silent Alertmanager gave', OUTAGE, async () => {
      const { answers } = await open();
      Object.assign(answers, ALERTMANAGER_DOWN);
      await pass(62 * SECOND);
      expect(notices()).toEqual([
        expect.stringMatching(/^Alertmanager has no fresh data since [^:]*:\d\d[^:]*\.$/),
      ]);
      expect(nodes()).toContain('c018');
    });
  });

  describe('on the return to a tab hidden for long', () => {
    const REFUSED = Object.fromEntries(Object.values(SUMMARIES).map((url) => [url, forbidden]));
    const listed = () => rowOf('c018') !== undefined;
    /** The site, whose tab has just shown again, and which now gives these answers. */
    async function comeBack(answers: Record<string, Answer>, first = ONE_DRAIN) {
      const site = await open('/operations', first);
      act(() => site.hide(true));
      await pass(5 * MINUTE);
      Object.assign(site.answers, answers);
      act(() => site.hide(false));
      return site;
    }

    it.each([
      ['the packs answer', ONE_DRAIN, null],
      ['they have been silent twice', PACKS_DOWN, 35],
      ['they refuse the account', REFUSED, 1],
    ])('lists what it listed, with no notice, until %s', OUTAGE, async (_, answers, end) => {
      await comeBack(answers);
      const quiet = /Slurm has no fresh data/;
      let left: number | null = null;
      for (let s = 0; s <= 45; s++) {
        // The two never contradict each other.
        expect(
          notices().some((n) => quiet.test(n)),
          `at ${s} s`
        ).toBe(!listed());
        if (left === null && !listed()) left = s;
        if (listed()) expect(notices()).toEqual([]);
        await pass(SECOND);
      }
      if (end === null) return expect(left).toBeNull();
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(end);
    });

    it('leaves out the maintenances of a Supervision that is silent, as its notice says', async () => {
      const { answers, hide } = await open();
      act(() => hide(true));
      // Three of its passes, which are every half hour, while the machine sleeps.
      vi.setSystemTime(Date.now() + 95 * MINUTE);
      answers[SUMMARIES.supervision] = down;
      act(() => hide(false));
      // Alertmanager answers.
      await pass(SECOND);
      expect(rowOf('c212')).toBeDefined();
      expect(notices()).toEqual([]);
      await pass(40 * SECOND);
      expect(rowOf('c212')!.Stage).toBe('Detected');
      expect(notices()).toEqual([
        expect.stringMatching(/^Supervision has .*: its old checks and maintenances are/),
      ]);
    });
  });

  it('lists the alerts and the Slurm nodes of a site without Supervision, with no notice', async () => {
    const { asked } = await open('/operations', { [SUMMARIES.supervision]: absent });
    expect(nodes()).toEqual(['c018', 'c212', 'c017']);
    expect(rowOf('c017')!.What).toContain('HostSystemLoadHigh');
    expect(rowOf('c212')!.What).toContain('DemoHostDown');
    expect(notices()).toEqual([]);
    expect(ofHosts(asked)).toEqual([]);
  });

  it('drops what a pack said once it is no longer installed', OUTAGE, async () => {
    const { answers } = await open('/operations', { [ALERTS]: () => json([]) });
    expect(nodes()).toEqual(['c017', 'c330', 'c212']);
    answers[SUMMARIES.supervision] = absent;
    answers[SUMMARIES.slurm] = absent;
    // Two 404 in a row, 30 s apart.
    await pass(62 * SECOND);
    expect(main()).toHaveTextContent('Nothing to handle');
    expect(notices()).toEqual([]);
  });

  describe('the panel of a row', () => {
    const panel = () => screen.getByRole('dialog');
    const columns = () =>
      within(within(panel()).getByRole('table', { name: 'Nodes' }))
        .getAllByRole('columnheader')
        .map((h) => h.textContent);

    it.each(BOTH)('has who is on it, and the jobs for an operator alone, as %s', async (role) => {
      await open('/operations?issue=c017', {}, role);
      expect(panel()).toHaveTextContent('Kernel errors (dmesg)');
      const jobs = role === 'operator' ? ['Jobs'] : [];
      expect(columns()).toEqual(['', 'Node', 'Cause', 'Slurm', ...jobs, 'Power', 'Who']);
      expect(panel()).toHaveTextContent('Also on these nodes: HostSystemLoadHigh (1)');
      expect(panel()).toHaveTextContent('unassigned');
      expect(within(panel()).queryAllByText('No running job')).toHaveLength(jobs.length);
      expect(panel()).not.toHaveTextContent(/Demo(?!Host)/);
      expect(within(panel()).getByRole('link', { name: 'Show these hosts' })).toBeVisible();
    });

    it('takes a comment, and shows it in its thread at once', async () => {
      await open('/operations?issue=c017');
      await pass(SECOND);
      expect(panel()).toHaveTextContent('Nothing on these nodes yet.');
      const text = within(panel()).getByRole('textbox', { name: /comment/i });
      fireEvent.change(text, { target: { value: 'Looking at the DIMM' } });
      fireEvent.click(within(panel()).getByRole('button', { name: 'Comment' }));
      await pass(SECOND);
      expect(panel()).toHaveTextContent('Looking at the DIMM');
      expect(panel()).not.toHaveTextContent('Nothing on these nodes yet.');
    });

    it('reads its thread again by itself after a failure', async () => {
      const site = await open('/operations');
      // The first-seen times are in the store by then: nothing moves its revision any more.
      await pass(25 * SECOND);
      site.answers[THREAD] = down;
      await act(() => site.router.navigate('/operations?issue=c017'));
      await pass(SECOND);
      expect(panel()).toHaveTextContent('The thread could not be read.');
      delete site.answers[THREAD];
      await pass(30 * SECOND);
      expect(panel()).not.toHaveTextContent('The thread could not be read.');
      expect(panel()).toHaveTextContent('Nothing on these nodes yet.');
    });

    it('keeps its thread when a refresh fails, and says why above it', async () => {
      const site = await open('/operations?issue=c017');
      const alice = site.store.as({ user: 'alice', role: 'operator' });
      alice.addNote(['c017'], 'Fan to swap');
      await pass(12 * SECOND);
      expect(panel()).toHaveTextContent('Fan to swap');
      expect(panel()).not.toHaveTextContent('Could not refresh');
      site.answers[THREAD] = noAnswer;
      alice.addNote(['c017'], 'Fan swapped');
      await pass(12 * SECOND);
      const said = within(panel()).getByText(/does not answer/);
      expect(said).toHaveTextContent(/^Could not refresh: BBUI does not answer\.$/);
      const thread = within(panel()).getByRole('list', { name: 'Thread' });
      expect(thread).toHaveTextContent('Fan to swap');
      expect(said.compareDocumentPosition(thread)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(panel()).not.toHaveTextContent('The thread could not be read.');
      delete site.answers[THREAD];
      await pass(30 * SECOND);
      expect(panel()).toHaveTextContent('Fan swapped');
      expect(panel()).not.toHaveTextContent('Could not refresh');
    });

    it('is taken from its button, for all to see on its row', async () => {
      await open('/operations?issue=c017');
      fireEvent.click(within(panel()).getByRole('button', { name: /Assign to me/ }));
      await pass(SECOND);
      expect(rowOf('c017')).toMatchObject({
        Stage: 'Assigned, yours',
        Who: expect.stringMatching(/you$/),
      });
      expect(stage('Assigned')).toHaveTextContent('Assigned11 node');
    });

    it('has no thread for a viewer, and asks for none', async () => {
      const { asked } = await open('/operations?issue=c017', {}, 'viewer');
      await pass(20 * SECOND);
      expect(panel()).not.toHaveTextContent('Thread');
      expect(asked.filter((path) => path.startsWith(API) && !path.startsWith(BOARD))).toEqual([]);
    });

    it('says who started a maintenance, and its next step', async () => {
      await open('/operations?issue=c212', {
        [routesOf('c212').detail]: () => json(hostDetail('c212', 'mlefevre')),
      });
      expect(panel()).toHaveTextContent(/1 node, since .*, started by mlefevre/);
      expect(panel()).toHaveTextContent('Step 2: Write down what was done');
    });

    it('has no column for a pack that is not installed', async () => {
      await open('/operations?issue=c330', {
        [SUMMARIES.slurm]: absent,
        [SUMMARIES.operation]: absent,
      });
      // slurmrestd answers, but no pack says that the host is a Slurm node.
      expect(columns()).toEqual(['', 'Node', 'Cause', 'Who']);
      expect(panel()).not.toHaveTextContent(/running job/);
      act(() => setWindowWidth(390));
      const cards = within(panel()).getByRole('list', { name: 'Nodes' });
      expect(cards).toHaveTextContent('c330');
      expect(cards).not.toHaveTextContent(/\d+ jobs?/);
    });

    it.each([
      ['refuses them', forbidden, 'Your account cannot read slurmrestd.'],
      ['is no longer there', absent, 'slurmrestd answered HTTP 404.'],
    ])('says that its jobs are old once slurmrestd %s', OUTAGE, async (_, answer, why) => {
      const { answers } = await open('/operations?issue=c017');
      expect(panel()).not.toHaveTextContent('Could not refresh');
      answers[BATCH_JOBS] = answer;
      await pass(62 * SECOND);
      expect(columns()).toContain('Jobs');
      expect(within(panel()).getByText(`Could not refresh: ${why}`)).toBeVisible();
    });

    it('says nothing of a refused slurmrestd whose jobs it does not show', OUTAGE, async () => {
      const { answers } = await open('/operations?issue=c330', { [SUMMARIES.slurm]: absent });
      answers[BATCH_JOBS] = forbidden;
      await pass(62 * SECOND);
      expect(panel()).not.toHaveTextContent('slurmrestd');
    });

    it('counts no job before slurmrestd has answered', OUTAGE, async () => {
      const { answers } = await open('/operations?issue=c017', { [BATCH_JOBS]: hang });
      expect(columns()).not.toContain('Jobs');
      expect(panel()).not.toHaveTextContent(/running job/);
      answers[BATCH_JOBS] = () => json({ jobs: [] });
      // The read that hangs ends after 35 s, and the next one goes 30 s later.
      await pass(70 * SECOND);
      expect(columns()).toContain('Jobs');
      expect(panel()).toHaveTextContent('No running job');
    });

    it('does not call a node out of Slurm while Slurm has not answered', async () => {
      await open('/operations?issue=c330', { [SUMMARIES.slurm]: hang });
      expect(panel()).not.toHaveTextContent('Not a Slurm node');
    });

    it('says who is on the same cause elsewhere', async () => {
      const alerts = [
        amAlert('DiskFull', { host: 'c018' }),
        { ...amAlert('DiskFull', { host: 'g042' }), startsAt: '2026-12-23T09:00:00.000Z' },
      ];
      const { source } = await open('/operations?issue=c018', { [ALERTS]: () => json(alerts) });
      expect(panel()).toHaveTextContent('DiskFull also on g042, for 1 h, unassigned');
      await act(() => source.store.claim(['g042'], 'jdoe', false));
      expect(panel()).toHaveTextContent('DiskFull also on g042, for 1 h, assigned to you');
    });

    it('does not say that an issue is over before the sources have answered', OUTAGE, async () => {
      const { answers } = await open('/operations?issue=c018', { [ALERTS]: hang });
      expect(panel()).toHaveTextContent('No data yet from Alertmanager');
      expect(panel()).not.toHaveTextContent('This issue is over');
      answers[ALERTS] = () => json([]);
      await pass(60 * SECOND);
      expect(panel()).toHaveTextContent('This issue is over');
    });

    it.each([
      ['Slurm', ONE_DRAIN, { [SUMMARIES.slurm]: down }, 'c018'],
      ['Supervision', {}, { [SUMMARIES.supervision]: oldPass() }, 'c330'],
      ['Alertmanager', QUIET, ALERTMANAGER_DOWN, 'c018'],
    ])(
      'does not say that an issue is over when %s goes quiet',
      OUTAGE,
      async (source, first, then, host) => {
        const { answers } = await open(`/operations?issue=${host}`, first);
        Object.assign(answers, then);
        await pass(130 * SECOND);
        expect(panel()).toHaveTextContent(`${source} has no fresh data since`);
        expect(panel()).not.toHaveTextContent('This issue is over');
      }
    );

    it('opens from a click on its row', async () => {
      const { router } = await open();
      fireEvent.click(within(table()).getByText('BMC answers (bmc)', { exact: false }));
      expect(router.state.location.search).toBe('?issue=c330');
      expect(panel()).toHaveTextContent('BMC answers (bmc)');
    });
  });
});

/** Over a hundred hosts, drawn at each answer. */
const CROWD_TIMEOUT = 30_000;

describe('Now with more hosts in maintenance than BBUI reads', () => {
  const names = Array.from({ length: 119 }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);
  const crowd = maintenances(Object.fromEntries(['c212', ...names].map((n) => [n, 'alice'])));
  const SAID = 'The first 100 of 120 hosts in maintenance show who and why';

  it(
    'says so to an operator, and reads the first 100',
    async () => {
      const { asked } = await openLive('/operations?stage=maintenance', crowd);
      await pass(5 * SECOND);
      expect(screen.getByText(SAID)).toBeVisible();
      expect(ofHosts(asked)).toHaveLength(200);
      expect(rows().map(({ Nodes, Who }) => [Nodes, Who.replace(/^A/, '')])).toEqual([
        ['c212,n[001-099] (100)', 'started by alice'],
        ['n[100-119] (20)', expect.stringMatching(/^—/)],
      ]);
    },
    CROWD_TIMEOUT
  );

  it(
    'says nothing of it to a viewer, who sees none',
    async () => {
      const { asked } = await openLive('/operations', crowd, 'viewer');
      await pass(5 * SECOND);
      expect(rowOf('n[001-119]')!.Nodes).toContain('(120)');
      expect(screen.queryByText(/The first 100/)).toBeNull();
      expect(ofHosts(asked)).toEqual([]);
    },
    CROWD_TIMEOUT
  );

  it(
    'says nothing of it at 100',
    async () => {
      const some = names.slice(0, 99);
      const by = Object.fromEntries(['c212', ...some].map((n) => [n, 'alice']));
      await openLive('/operations', maintenances(by));
      expect(rowOf('n[001-099]')!.Nodes).toContain('(100)');
      expect(screen.queryByText(/The first 100/)).toBeNull();
    },
    CROWD_TIMEOUT
  );
});
