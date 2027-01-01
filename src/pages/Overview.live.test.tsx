import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_CHOICE_KEYS } from '../app/keptChoice';
import { OPTIONAL_TOOLS, type OptionalTool } from '../app/mode';
import type { Role } from '../app/role';
import { mapsSiteKey } from '../components/maps/modes';
import { newsCounter, newsWindow, queryCounter } from '../components/news/fixtures/news';
import { LIVE_DEFAULTS } from '../config';
import error422 from '../live/fixtures/error-422.json';
import hosts from '../live/fixtures/hosts.json';
import {
  ALERTS,
  amAlert,
  AUDIT_LINES,
  auditAnswer,
  BATCH_JOBS,
  down,
  firing,
  hang,
  hostDetail,
  HOSTS,
  json,
  absent,
  OPERATION_JOBS,
  PENDING,
  QUERY,
  RANGE,
  refuse,
  routesOf,
  SILENCES,
  SLURM_JOBS,
  SUMMARIES,
  summaryNow,
  SUPERVISION_HOSTS,
  type Answer,
} from '../live/fixtures/site';
import { BOARD } from '../live/fixtures/store';
import {
  ALERTMANAGER_DOWN,
  ALL_DOWN,
  flat,
  forbidden,
  maintenances,
  notFound,
  oldPass,
  openLive,
  OUTAGE,
  OUTAGE_TIMEOUT,
  PACKS_DOWN,
  pass,
  PROMETHEUS_DOWN,
  SECOND,
  webPage,
} from './fixtures/livePage';
import { serviceRow, servicesWord } from './overview/fixtures/services';
import { said, tile, tiles } from './overview/fixtures/tiles';

// jsdom has no scrollIntoView, which the palette calls.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  // These sites are small enough for a tile per host: the map read here is the one of the marks.
  localStorage.setItem(
    MAP_CHOICE_KEYS.overview,
    JSON.stringify({ layout: 'marks', site: mapsSiteKey(LIVE_DEFAULTS.maps) })
  );
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.useRealTimers();
  localStorage.clear();
});

const main = () => screen.getByRole('main');
const HAPPENED = 'What happened';
/** The rows of What happened, and what stands in their place. */
const happened = () => screen.getByRole('region', { name: `${HAPPENED}, scrollable` });
const happenedTitle = () => screen.queryByRole('heading', { name: HAPPENED });
/** The whole card, its line under the title too. */
const happenedCard = () => happened().parentElement!.parentElement!;
/** The packs, with no job in their lists. */
const noJobs = () => json({ jobs: [] });
const NO_JOBS = { [OPERATION_JOBS]: noJobs, [SLURM_JOBS]: noJobs };
const ISSUES = 'Issues, nobody on it';
const FIRING = 'Firing alerts';
const COMPUTE = 'Compute in production';
const INFRASTRUCTURE = 'Infrastructure OK';
const RUNNING = 'Jobs running';
const ALLOCATED = 'CPU and GPU allocated';
/** The tiles that count what the packs say of the hosts. */
const COUNTS = [INFRASTRUCTURE, COMPUTE, RUNNING];
const TILES = [ISSUES, FIRING, ...COUNTS, ALLOCATED];
/** The labels of the tiles, in their order. */
const labels = () =>
  tiles().map((cell) =>
    [...TILES, 'CPU allocated', 'Hosts OK'].find((label) => cell.textContent.startsWith(label))
  );
/** What the tiles say of the fixture's site while all answer. */
const COMPUTE_SAID = `${COMPUTE}3 / 52 out of production`;
const INFRASTRUCTURE_SAID = `${INFRASTRUCTURE}1 / 1all OK`;
const JOBS_SAID = `${RUNNING}346 pending`;
/** Of the CPUs and the GPUs. */
const HALF = `${ALLOCATED}50 %CPU50 %GPUgiven to jobs by Slurm`;
const needs = () => screen.getByRole('region', { name: 'What needs someone' });
const rows = () => within(needs()).getAllByRole('row').slice(1);
/** The nodes of each row of the list, in its order. */
const needing = () => rows().map((row) => within(row).getAllByRole('cell')[1]!.textContent);
const rowOf = (nodes: string) => rows()[needing().indexOf(nodes)];
/** The link of the alerts under the list, with what it says of them. */
const alertsLink = () => within(needs()).queryByRole('link', { name: /alerts? fires?/ });
/** What the window of the services has among the sentences of one. */
const expectNote = (name: string, text: string) => expect(serviceRow(name)).toHaveTextContent(text);
/** What only an answer can say. */
const NONE =
  /(?<![\d.])0 (?!of \d services)|no issue|Nothing needs anyone|No new issue|Nothing new|Nothing happened|No action (yet|in)/;

/** The shell around the page too, for its sidebar. */
const expectNoNone = () => expect(document.body).not.toHaveTextContent(NONE);
const expectNoNumber = (label: string) => expect(said(label)).not.toMatch(/\d|all OK|Stale/);

describe('the overview of a live site', () => {
  it('draws what Prometheus, Alertmanager, Loki and slurmrestd give', async () => {
    const drain = { pack: 'slurm', action: 'drain', hosts: 'c[017-018]', message: 'DIMM' };
    await openLive('/', {
      [AUDIT_LINES]: () => json(auditAnswer({ ...drain, at: Date.now() - 60_000 })),
    });
    expect(screen.getByText('Cluster, 6 hosts')).toBeVisible();
    expect(labels()).toEqual(TILES);
    expect(said(ISSUES)).toContain(`${ISSUES}33 nodes, oldest 3 h 55 (c018)`);
    expect(said(COMPUTE)).toContain(COMPUTE_SAID);
    expect(said(INFRASTRUCTURE)).toContain(INFRASTRUCTURE_SAID);
    expect(said(RUNNING)).toContain(JOBS_SAID);
    expect(said(FIRING)).toBe(`${FIRING}31 about no host, 1 silenced`);
    expect(said(ALLOCATED)).toBe(HALF);
    expect(needing()).toEqual(['c018', 'c017', 'c330', 'c212']);
    expect(alertsLink()).toHaveTextContent('3 alerts fire, 1 of them about no host');
    expect(main()).toHaveTextContent('532.0 kW');
    expect(happened()).toHaveTextContent('Drain c[017-018] Slurm by jdoe');
    expect(servicesWord()).toHaveTextContent('6 services OK');
    expectNoNone();
  });

  describe('what happened', () => {
    it('waits for Loki, under the events of the alerts it has', OUTAGE, async () => {
      const { answers } = await openLive('/', { ...NO_JOBS, [AUDIT_LINES]: hang });
      expect(happened()).toHaveTextContent('No data yetNo answer yet from Loki.');
      expectNoNone();
      answers[ALERTS] = () => json([amAlert('NodeDown', { host: 'c017' })]);
      await pass(30 * SECOND);
      expect(within(happened()).getByRole('list')).toHaveTextContent('NodeDown');
      expect(happened()).toHaveTextContent(/No answer yet from Loki\.$/);
      answers[AUDIT_LINES] = down;
      await pass(2 * 60 * SECOND);
      expect(happened()).toHaveTextContent(/The tool does not answer$/);
      expect(document.body).toHaveTextContent('Loki has not answered');
    });

    it('says under its events that a later read was refused', OUTAGE, async () => {
      const at = Date.now() - 60_000;
      const drain = { at, pack: 'slurm', action: 'drain', hosts: 'c017', message: 'DIMM' };
      const { answers } = await openLive('/', { [AUDIT_LINES]: () => json(auditAnswer(drain)) });
      expect(happenedCard()).not.toHaveTextContent('Could not refresh');
      answers[AUDIT_LINES] = forbidden;
      await pass(60 * SECOND);
      expect(happened()).toHaveTextContent('DIMM');
      expect(happenedCard()).toHaveTextContent(
        /Could not refresh: Your account cannot read Loki\.$/
      );
    });

    it('leaves to the banner a Loki that goes silent after it answered', OUTAGE, async () => {
      const { answers } = await openLive('/');
      answers[AUDIT_LINES] = down;
      await pass(2 * 60 * SECOND);
      expect(happenedCard()).not.toHaveTextContent('Could not refresh');
      expect(document.body).toHaveTextContent('Loki has not answered');
    });

    it('waits for Alertmanager too, whose alerts write events', async () => {
      await openLive('/', { ...NO_JOBS, [ALERTS]: hang });
      expect(happened()).toHaveTextContent('No data yetNo answer yet from Alertmanager.');
    });

    it('says that nothing happened once all have answered', async () => {
      await openLive('/', { ...NO_JOBS, [ALERTS]: () => json([]) });
      expect(happened()).toHaveTextContent('Nothing happened in 24 hours');
      expect(servicesWord()).toHaveTextContent('6 services OK');
    });

    it('lists the jobs alone on a site without Loki, which its source says', async () => {
      const { urls } = await openLive('/', {}, 'operator', LIVE_DEFAULTS, []);
      expect(happened()).toHaveTextContent('c[211-212]');
      expect(happened()).not.toHaveTextContent('NodeDown');
      expect(happenedCard()).toHaveTextContent(
        'Actions of the Operation and Slurm packs. The events need Loki.'
      );
      expect(screen.queryByRole('radio', { name: 'Everything' })).toBeNull();
      expectNote('Loki', 'Not configured on this site');
      expect(urls().filter((url) => url.includes('relay/loki/'))).toEqual([]);
    });
  });

  describe('the jobs', () => {
    it('wait for Slurm, then say why, then how many there are', OUTAGE, async () => {
      const { answers } = await openLive('/', { [SUMMARIES.slurm]: down });
      expect(said(RUNNING)).toContain(`${RUNNING}No data yetNo answer yet from Slurm.`);
      await pass(31 * SECOND);
      expect(said(RUNNING)).toContain(`${RUNNING}No data yetThe tool does not answer`);
      const text = '3 ok, 2 drained, 0/608 CPUs allocated, 0 running, 0 pending jobs';
      answers[SUMMARIES.slurm] = () =>
        json({ ...summaryNow('slurm'), cluster: { state: 'ok', text } });
      await pass(31 * SECOND);
      expect(said(RUNNING)).toContain(`${RUNNING}00 pending`);
    });

    it('stay when a later read is refused, and say so', async () => {
      const { answers } = await openLive('/');
      answers[SUMMARIES.slurm] = forbidden;
      await pass(31 * SECOND);
      expect(said(RUNNING)).toContain(
        `${JOBS_SAID}Could not refresh: Your account cannot read Slurm.`
      );
    });

    // They are in the summary of the pack, which every role reads.
    it.each<[string, Role, readonly OptionalTool[], Answer?]>([
      ['on a site without slurmrestd', 'operator', []],
      ['for a viewer, who does not read it', 'viewer', OPTIONAL_TOOLS],
      ['while it is down', 'operator', OPTIONAL_TOOLS, down],
      ['while it refuses the account', 'operator', OPTIONAL_TOOLS, forbidden],
    ])('do without slurmrestd %s', async (_, role, tools, answer) => {
      const first = answer && { [BATCH_JOBS]: answer };
      await openLive('/', first, role, LIVE_DEFAULTS, tools);
      expect(said(RUNNING)).toBe(JOBS_SAID);
      expect(said(ALLOCATED)).toBe(HALF);
    });
  });

  it('hides from a viewer what it hides in the demo', async () => {
    await openLive('/', {}, 'viewer');
    expect(tile(COMPUTE)).toBeVisible();
    expect(needs()).toBeVisible();
    expect(happenedTitle()).toBeNull();
  });

  it('states nothing before any answer', async () => {
    await openLive('/', {
      [HOSTS]: hang,
      [ALERTS]: hang,
      [SILENCES]: hang,
      [PENDING]: hang,
      [QUERY]: hang,
      [RANGE]: hang,
      [AUDIT_LINES]: hang,
    });
    expect(main()).toHaveTextContent(/^Cluster overviewClusterChecking the services/);
    for (const label of [ISSUES, ...COUNTS]) {
      expect(said(label)).toContain(`${label}No data yetNo answer yet from the host list.`);
    }
    for (const label of TILES) expectNoNumber(label);
    expect(needs()).toHaveTextContent(
      'No data yet from the host listNo answer yet from the host list.'
    );
    // No count in the link either.
    expect(within(needs()).getByRole('link', { name: 'Operations' })).toBeVisible();
    expect(alertsLink()).toBeNull();
    expect(main()).toHaveTextContent('CPU —GPU —');
    expect(main()).toHaveTextContent('Power—');
    expectNoNone();
  });

  it('states nothing with every tool down', async () => {
    await openLive('/', ALL_DOWN);
    await pass(40 * SECOND);
    for (const label of TILES) {
      expect(said(label)).toContain('The tool does not answer');
      expectNoNumber(label);
    }
    expect(needs()).toHaveTextContent('No data yet from the host listThe tool does not answer');
    expectNoNone();
  });

  it('says no data for the alerts while Alertmanager alone does not answer', async () => {
    await openLive('/', ALERTMANAGER_DOWN);
    // The issues that the packs give, and what they are without.
    expect(said(ISSUES)).toMatch(/22 nodes.*No answer yet from Alertmanager\.$/);
    expect(needing()).toEqual(['c017', 'c330', 'c212']);
    expect(alertsLink()).toBeNull();
    expect(queryCounter()).toBeNull();
    expect(said(ALLOCATED)).toBe(HALF);
    // Under the jobs.
    expect(happened()).toHaveTextContent(/c\[211-212\].*No answer yet from Alertmanager\.$/);
    expectNoNone();
  });

  it.each([
    ['a 404', notFound, 'Alertmanager answered HTTP 404.'],
    ['a web page', webPage, 'Alertmanager answered something BBUI cannot read.'],
  ])('says what Alertmanager answered when that is %s', async (_, answer, sentence) => {
    await openLive('/', { [ALERTS]: answer });
    expect(said(ISSUES)).toMatch(new RegExp(`22 nodes.*\\)${sentence}$`));
    expect(alertsLink()).toBeNull();
    expect(happened()).toHaveTextContent(new RegExp(`${sentence}$`));
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toHaveTextContent(sentence);
    expect(screen.queryByText(/No answer yet from Alertmanager/)).toBeNull();
  });

  it.each([
    ['answers 404', notFound, 'Alertmanager answered HTTP 404.'],
    ['refuses the account', forbidden, 'Your account cannot read Alertmanager.'],
  ])('says that the alerts are old once Alertmanager %s', async (_, answer, sentence) => {
    const { answers } = await openLive('/');
    const SAID = `Could not refresh: ${sentence}`;
    expect(document.body).not.toHaveTextContent(/Could not refresh/);
    answers[ALERTS] = answer;
    await pass(11 * SECOND);
    // The tile and the link of the alerts, which keep what they said.
    expect(screen.getAllByText(SAID)).toHaveLength(2);
    expect(said(FIRING)).toBe(`${FIRING}31 about no host, 1 silenced${SAID}`);
    expect(alertsLink()!.closest('li')).toHaveTextContent(
      `3 alerts fire, 1 of them about no host${SAID}`
    );
    expect(needing()).toContain('c018');
    expect(screen.queryByText(/has not answered/)).toBeNull();
    answers[ALERTS] = () => json([]);
    await pass(31 * SECOND);
    expect(document.body).not.toHaveTextContent(/Could not refresh/);
    expect(alertsLink()).toBeNull();
    expect(needing()).not.toContain('c018');
  });

  it('leaves an outage of Alertmanager to the banner', async () => {
    const { answers } = await openLive('/');
    Object.assign(answers, ALERTMANAGER_DOWN);
    await pass(40 * SECOND);
    expect(screen.getByText(/has not answered/)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/Could not refresh/);
  });

  it('counts no pending alert, and no CPU, while only Prometheus does not answer', async () => {
    await openLive('/', { ...PROMETHEUS_DOWN, [AUDIT_LINES]: hang });
    expect(said(ISSUES)).toContain(`${ISSUES}33 nodes`);
    expect(alertsLink()).toHaveTextContent('3 alerts fire');
    expectNoNumber(ALLOCATED);
    expectNoNone();
  });

  it('has the alerts and their issues while the silences have not answered', async () => {
    await openLive('/', { [SILENCES]: down });
    // The fourth is silenced.
    expect(alertsLink()).toHaveTextContent('3 alerts fire, 1 of them about no host');
    expect(said(ISSUES)).toContain(`${ISSUES}33 nodes`);
    expect(needing()).toEqual(['c018', 'c017', 'c330', 'c212']);
  });

  it('has no word of an alert once Alertmanager has said that none fires', async () => {
    await openLive('/', { [ALERTS]: () => json([]), [PENDING]: () => json(firing()) });
    expect(alertsLink()).toBeNull();
    expect(said(ISSUES)).toMatch(/22 nodes, oldest 2 h 59 \(c017\)$/);
    expect(needing()).toEqual(['c017', 'c330', 'c212']);
  });

  describe('when slurm_exporter gives nothing', () => {
    const nothing = () => json({ status: 'success', data: { resultType: 'matrix', result: [] } });
    /** The series of Slurm have no point over the windows that `none` picks. */
    const stopped =
      (none: (seconds: number) => boolean): Answer =>
      (query, signal) =>
        /slurm/.test(query.get('query')!) &&
        none(Number(query.get('end')) - Number(query.get('start')))
          ? nothing()
          : flat(0.5)(query, signal);

    it('now, keeps the CPU and the GPU tiles, and says so', async () => {
      await openLive('/', { [RANGE]: stopped((seconds) => seconds <= 30) });
      const expectNoSample = () => {
        expect(said(ALLOCATED)).toBe(`${ALLOCATED}—CPU—GPUNo sample now`);
      };
      expectNoSample();
      expect(main()).not.toHaveTextContent('Power—');
      // The pause holds the charts, not the tiles: they still say "now".
      fireEvent.click(screen.getByRole('button', { name: /pause/i }));
      await pass(SECOND);
      expectNoSample();
    });

    it('over the whole range either, takes the site for one with no GPU', async () => {
      await openLive('/', { [RANGE]: stopped(() => true) });
      expect(said('CPU allocated')).toBe('CPU allocated—No sample now');
      expect(screen.queryByText(ALLOCATED)).toBeNull();
    });
  });

  describe('once the login is refused', () => {
    const LOGIN = 'Your login is no longer accepted.';
    /** The banner says it, and nothing else does. */
    const expectOnlyTheBanner = () => {
      expect(document.body.textContent.match(/login/g)).toHaveLength(1);
      expect(screen.getByRole('alert')).toHaveTextContent(LOGIN);
      expect(document.body).not.toHaveTextContent(/Could not refresh|query failed|Could not read/);
    };

    it.each([
      ['a read of Alertmanager', ALERTS],
      ['a chart', RANGE],
    ])('by %s, keeps the values and says so in the banner alone', OUTAGE, async (_, url) => {
      const { answers } = await openLive('/');
      answers[url] = refuse;
      for (let s = 0; s < 80; s += 5) {
        await pass(5 * SECOND);
        expect(document.body).not.toHaveTextContent(/Could not refresh/);
      }
      expectOnlyTheBanner();
      expect(said(ALLOCATED)).toBe(HALF);
      expect(said(INFRASTRUCTURE)).toContain(INFRASTRUCTURE_SAID);
      expect(main()).toHaveTextContent('532.0 kW');
      expect(needing()).toContain('c018');
    });

    it('states nothing for a tile that never had an answer', async () => {
      await openLive('/', { [RANGE]: refuse });
      for (let s = 0; s < 40; s += 5) {
        expectOnlyTheBanner();
        expect(said(ALLOCATED)).toBe(`${ALLOCATED}—CPU—GPU`);
        expect(main()).toHaveTextContent('CPU —GPU —');
        expect(main()).toHaveTextContent('Power—');
        // The refusal stops the reads before the host list has answered.
        for (const label of [ISSUES, ...COUNTS]) {
          expect(said(label)).toContain('No data yetNo answer yet from the host list.');
          expectNoNumber(label);
        }
        expect(needs()).toHaveTextContent('No data yet from the host list');
        await pass(5 * SECOND);
      }
    });
  });

  describe('when Prometheus rejects the first question', () => {
    // The headline asks the last 30 s, the curve the range of the page.
    const rejecting =
      (rejects: (seconds: number) => boolean): Answer =>
      (query, signal) =>
        rejects(Number(query.get('end')) - Number(query.get('start')))
          ? json(error422, 422)
          : flat(0.5)(query, signal);
    const both = () => true;
    const headline = (seconds: number) => seconds <= 30;
    const curve = (seconds: number) => seconds > 30;
    const FAILED = `No dataCPUNo dataGPUThe query failed${error422.error}`;

    it.each([
      ['both', both, FAILED],
      ['the headline', headline, FAILED],
      // The tiles draw no curve: the range only says whether the series is there.
      ['the curve', curve, HALF.slice(ALLOCATED.length)],
    ])(
      'gives its sentence on the tile that lacks it, and no banner: %s',
      async (_, rejects, text) => {
        await openLive('/', { [RANGE]: rejecting(rejects) });
        expect(said(ALLOCATED)).toBe(`${ALLOCATED}${text}`);
        await pass(31 * SECOND);
        expect(screen.queryByText(/has not answered/)).toBeNull();
      }
    );

    it.each([
      ['both', both],
      ['the headline', headline],
      ['the curve', curve],
    ])('gives its sentence on the card of the charts: %s', async (_, rejects) => {
      await openLive('/', { [RANGE]: rejecting(rejects) });
      expect(screen.getByRole('region', { name: 'Load and power' })).toHaveTextContent(
        error422.error
      );
    });
  });
});

describe('the shell of a live site', () => {
  it('lists no host to watch while no pack says how they are, and says why', async () => {
    await openLive('/', PACKS_DOWN);
    expect(sidebarLink('No host data yet')).toBeInTheDocument();
    expect(screen.queryByText(/^See all/)).toBeNull();
  });

  it('does not promise finished jobs in the bell while the packs give none', async () => {
    await openLive('/', { [OPERATION_JOBS]: down, [SLURM_JOBS]: down });
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toHaveTextContent(
      /No notificationAlerts and services that stop answering show up here\.$/
    );
  });

  it('promises them in the bell once the packs give theirs', async () => {
    await openLive('/');
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toHaveTextContent(
      /No notificationAlerts, finished jobs and services that stop answering show up here\.$/
    );
  });

  const search = (text: string) => {
    fireEvent.click(screen.getByRole('button', { name: /Search pages and hosts/ }));
    fireEvent.change(screen.getByPlaceholderText(/page or host/), {
      target: { value: text },
    });
  };

  it('finds a host in the palette by the inventory, with no state while no pack answers', async () => {
    await openLive('/', PACKS_DOWN);
    search('c017');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^c017r01$/);
  });

  it('does not say in the palette that nothing matches before the host list has answered', async () => {
    await openLive('/', { [HOSTS]: hang });
    search('c017');
    expect(screen.getByText('No page matches. No answer yet from the host list.')).toBeVisible();
    expect(screen.queryByText('Nothing matches.')).toBeNull();
  });
});

const layer = (value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Map layer' }), { target: { value } });
const layers = () =>
  within(screen.getByRole('combobox', { name: 'Map layer' }))
    .getAllByRole('option')
    .map((o) => o.textContent);
const map = () => screen.getByRole('region', { name: 'Cluster map' });
const host = (name: string) => within(map()).getByRole('button', { name: new RegExp(`^${name},`) });
const pressKeys = (...keys: string[]) => {
  for (const key of keys) fireEvent.keyDown(document.body, { key });
};
const sidebarLink = (name: string) => screen.queryByRole('link', { name });
const palette = (text: string) => {
  fireEvent.click(screen.getByRole('button', { name: /Search pages and hosts/ }));
  fireEvent.change(screen.getByPlaceholderText(/page/), { target: { value: text } });
};

const SUPERVISION_ONLY = { [SUMMARIES.operation]: absent, [SUMMARIES.slurm]: absent };

describe.each(['operator', 'viewer'] as const)('the packs of a live site, as %s', (role) => {
  const operates = role === 'operator';

  it('counts the hosts, gives their power, and lists those that need a look', async () => {
    await openLive('/', {}, role);
    expect(labels()).toEqual(TILES);
    expect(said(COMPUTE)).toContain(COMPUTE_SAID);
    expect(said(INFRASTRUCTURE)).toContain(INFRASTRUCTURE_SAID);
    expect(needing()).toEqual(['c018', 'c017', 'c330', 'c212']);
    expect(layers()).toEqual(['Federated', 'Supervision', 'Power', 'Slurm', 'Alerts']);
    expect(host('c330')).toHaveAccessibleName('c330, Error');
    expect(screen.getByText('Watch list')).toBeInTheDocument();
    expect(screen.getByText('See all 3')).toBeInTheDocument();
    if (!operates) return expect(happenedTitle()).toBeNull();
    expect(happenedCard()).toHaveTextContent('The last 24 hours');
    expect(happened()).toHaveTextContent('c[211-212]');
  });

  it('shows a site with Supervision only as that', async () => {
    await openLive('/', SUPERVISION_ONLY, role);
    for (const name of ['Operation', 'Slurm']) {
      expectNote(name, 'Not installed on this site');
    }
    // The red of Supervision's hosts is not its own: it answers.
    expect(servicesWord()).toHaveTextContent(operates ? /^4 services OK$/ : /^3 services OK$/);
    // Nothing tells the compute nodes from the others, and there is no job.
    expect(labels()).toEqual([ISSUES, FIRING, 'Hosts OK']);
    expect(tile('Hosts OK')).toHaveTextContent('Hosts OK3 / 62 in error: c017, c330');
    expect(main()).toHaveTextContent('532.0 kW');
    expect(layers()).toEqual(['Federated', 'Supervision', 'Alerts']);
    // Loki has the events of Supervision: there is a card, with nothing to pick.
    if (operates) expect(happenedTitle()).toBeVisible();
    else expect(happenedTitle()).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Everything' })).toBeNull();
    expect(sidebarLink('Slurm')).toBeNull();
  });

  it('states nothing of the hosts with every pack down since the page opened', async () => {
    await openLive('/', PACKS_DOWN, role);
    await pass(40 * SECOND);
    for (const label of COUNTS) {
      expect(said(label)).toContain(`${label}No data yetThe tool does not answer`);
      expectNoNumber(label);
    }
    // The alerts still make issues.
    expect(said(ISSUES)).toMatch(/33 nodes.*\)The tool does not answer$/);
    expect(needing()).toEqual(['c018', 'c212', 'c017']);
    expect(needs()).not.toHaveTextContent('unknown state');
    for (const name of ['Supervision', 'Operation', 'Slurm']) {
      expect(serviceRow(name)).toHaveTextContent(/down, \d+ s/);
    }
    layer('sup');
    expect(host('c017')).toHaveAccessibleName('c017, No data yet');
    expect(map()).not.toHaveTextContent('Never probed');
    layer('slurm');
    expect(host('c017')).toHaveAccessibleName('c017, Unknown or old data');
    expect(sidebarLink('No host data yet')).toBeInTheDocument();
    expect(screen.queryByText(/^See all/)).toBeNull();
    // No element of the page says any of these.
    for (const text of ['None', 'Never probed', 'all OK', 'No action yet']) {
      expect(within(main()).queryByText(text)).toBeNull();
    }
    expect(main()).not.toHaveTextContent(/Never probed|all OK|No action yet/);
    if (!operates) return expect(happenedTitle()).toBeNull();
    expect(happened()).toHaveTextContent(/The tool does not answer$/);
  });

  // A pack that has just started: its summary names no host yet.
  const started = () => json({ ...summaryNow('slurm'), hosts: {} });

  it('calls no host out of Slurm while the summary of Slurm names none', async () => {
    await openLive('/', { [SUMMARIES.slurm]: started }, role);
    for (const label of COUNTS) {
      expect(said(label)).toContain(`${label}No data yetNo answer yet from Slurm.`);
      expectNoNumber(label);
    }
    layer('slurm');
    expect(host('c017')).toHaveAccessibleName('c017, Unknown or old data');
    expect(map()).toHaveTextContent('Not a Slurm node 0');
  });

  it('says of a pack that the account cannot read it', async () => {
    await openLive('/', { [SUMMARIES.supervision]: forbidden }, role);
    expectNote('Supervision', 'Your account cannot read Supervision.');
    layer('sup');
    expect(host('c017')).toHaveAccessibleName('c017, No data yet');
  });

  it('says no data on the alerts layer while Alertmanager has never answered', async () => {
    await openLive('/', ALERTMANAGER_DOWN, role);
    layer('alerts');
    expect(host('c212')).toHaveAccessibleName('c212, No data yet');
    expect(map()).not.toHaveTextContent('No alert');
  });

  it('counts nothing before the host list has answered', async () => {
    await openLive('/', { [HOSTS]: hang }, role);
    for (const label of [ISSUES, ...COUNTS]) {
      expect(said(label)).toContain(`${label}No data yetNo answer yet from the host list.`);
      expectNoNumber(label);
    }
  });
});

describe('the jobs in what happened, on a live site without Loki', () => {
  const open = (answers: Record<string, Answer>) =>
    openLive('/', answers, 'operator', LIVE_DEFAULTS, []);

  it.each<[string, Record<string, Answer>, string]>([
    ['both job lists', NO_JOBS, 'Operation and Slurm packs'],
    [
      'the one pack that is installed',
      { [SUMMARIES.slurm]: absent, [OPERATION_JOBS]: noJobs },
      'Operation pack',
    ],
  ])('says that there is no action once it has heard from %s', async (_, answers, packs) => {
    await open(answers);
    expect(happenedCard()).toHaveTextContent(`Actions of the ${packs}. The events need Loki.`);
    expect(happened()).toHaveTextContent('No action yet');
  });

  it.each<[string, Record<string, Answer>]>([
    ['the list of Slurm', { [OPERATION_JOBS]: noJobs, [SLURM_JOBS]: down }],
    ['Slurm, alone', { [SUMMARIES.operation]: absent, [SUMMARIES.slurm]: down }],
  ])('waits for %s', async (_, answers) => {
    await open(answers);
    expect(happened()).toHaveTextContent('No data yetNo answer yet from Slurm.');
    expect(screen.queryByText('No action yet')).toBeNull();
  });

  it('says that the jobs are refused while the summary of Slurm names no host', async () => {
    await open({
      [SUMMARIES.slurm]: () => json({ ...summaryNow('slurm'), hosts: {} }),
      [OPERATION_JOBS]: noJobs,
      [SLURM_JOBS]: forbidden,
    });
    expect(happened()).toHaveTextContent('No data yetYour account cannot read Slurm.');
  });

  it('shows the jobs of the pack that answered, and waits for the other', async () => {
    await open({ [SLURM_JOBS]: down });
    expect(happened()).toHaveTextContent(/c212.*No answer yet from Slurm\.$/);
  });
});

describe('the way to Slurm on a live site', () => {
  const noSlurm = { [SUMMARIES.slurm]: absent };

  it('is in the sidebar, the palette and the shortcuts while the pack has not answered', async () => {
    await openLive('/', { [SUMMARIES.slurm]: down });
    expect(sidebarLink('Slurm')).toBeInTheDocument();
    pressKeys('g', 's');
    await pass(SECOND);
    expect(screen.getByRole('heading', { level: 1, name: /Slurm/ })).toBeInTheDocument();
  });

  it('is gone from them on a site without the pack', async () => {
    const { router } = await openLive('/', noSlurm);
    expect(sidebarLink('Slurm')).toBeNull();
    pressKeys('g', 's');
    await pass(SECOND);
    expect(router.state.location.pathname).toBe('/');
    pressKeys('?');
    expect(screen.queryByText('Go to Slurm')).toBeNull();
    expect(screen.getByText('Go to Alerts')).toBeInTheDocument();
  });

  it('is not in the palette of a site without the pack', async () => {
    await openLive('/', noSlurm);
    palette('slurm');
    expect(screen.queryByRole('option', { name: /Slurm/ })).toBeNull();
  });

  it.each(['operator', 'viewer'] as const)('ends on Not found at /slurm, as %s', async (role) => {
    await openLive('/slurm', noSlurm, role);
    expect(main()).toHaveTextContent('Page not found');
    expect(main()).not.toHaveTextContent('operator level');
  });
});

const BOTH = ['operator', 'viewer'] as const;
// A viewer's row of the watch list leads nowhere: it is a button.
const watched = (role: 'operator' | 'viewer', name: string) =>
  screen.queryByRole(role === 'viewer' ? 'button' : 'link', {
    name: new RegExp(`^${name}\\s*(Error|Maint|Unknown)`),
  });
const seeAll = () => screen.getByRole('link', { name: /^See all/ });

/** The tiles that count what a pack says, and cannot without it. Operation has none. */
const COUNTED_FROM = [
  ['Supervision', SUMMARIES.supervision, [INFRASTRUCTURE]],
  ['Operation', SUMMARIES.operation, []],
  ['Slurm', SUMMARIES.slurm, COUNTS],
] as const;
const SAID: Record<string, string> = {
  [COMPUTE]: COMPUTE_SAID,
  [INFRASTRUCTURE]: INFRASTRUCTURE_SAID,
  [RUNNING]: JOBS_SAID,
};

describe.each(BOTH)('a pack that refuses the account, as %s', (role) => {
  it.each(COUNTED_FROM)(
    'is not said to be silent: %s',
    async (pack, url, without: readonly string[]) => {
      await openLive('/', { [url]: forbidden }, role);
      const refused = `Your account cannot read ${pack}.`;
      for (const label of COUNTS) {
        expect(said(label)).toBe(
          without.includes(label) ? `${label}No data yet${refused}` : SAID[label]
        );
      }
      expectNote(pack, refused);
      expect(main()).not.toHaveTextContent('has not answered');
    }
  );

  it.each(COUNTED_FROM)('has what it counts said to be old, once it is %s', async (pack, url) => {
    const { answers } = await openLive('/', {}, role);
    expect(main()).not.toHaveTextContent('Could not refresh');
    answers[url] = forbidden;
    await pass(31 * SECOND);
    const old = `Could not refresh: Your account cannot read ${pack}.`;
    // Each pack has its word on whether a host is OK; Slurm alone on the nodes and the jobs.
    for (const label of COUNTS) {
      const isOld = label === INFRASTRUCTURE || pack === 'Slurm';
      expect(said(label)).toBe(`${SAID[label]}${isOld ? old : ''}`);
    }
  });
});

describe.each(BOTH)('an Operation that refuses the account after it answered, as %s', (role) => {
  const REFUSED = 'Could not refresh: Your account cannot read Operation.';
  /** What the page says is old, line by line. */
  const oldLines = () =>
    within(main())
      .queryAllByText(/^Could not refresh/)
      .map((line) => line.textContent);

  it('has its power states said to be refused, and left out of the map', async () => {
    const { answers } = await openLive('/', {}, role);
    expect(oldLines()).toEqual([]);
    expect(map()).not.toHaveTextContent('Not on the map');
    answers[SUMMARIES.operation] = forbidden;
    await pass(31 * SECOND);
    expectNote('Operation', 'Your account cannot read Operation.');
    expect(map()).toHaveTextContent('Not on the map: Operation (unavailable).');
    expect(oldLines()).toEqual([REFUSED]);
  });

  it('has it said apart from the curve that could not refresh either', OUTAGE, async () => {
    const { answers } = await openLive('/', {}, role);
    answers[RANGE] = () => json(error422, 422);
    // The curve of the power is asked again every minute.
    await pass(61 * SECOND);
    const tiles = `Could not refresh: ${error422.error}`;
    const curves = ['the CPUs allocated', 'the GPUs allocated', 'the power'].map(
      (what) => `Could not refresh ${what}: ${error422.error}`
    );
    // The tile of the CPUs and the GPUs, then each query of the charts by its name.
    expect(oldLines()).toEqual([tiles, ...curves]);
    answers[SUMMARIES.operation] = forbidden;
    await pass(31 * SECOND);
    expect(oldLines()).toEqual([REFUSED, tiles, ...curves]);
    expect(said(INFRASTRUCTURE)).toContain(`${INFRASTRUCTURE_SAID}${REFUSED}`);
    expect(said(ALLOCATED)).toBe(`${HALF}${tiles}`);
  });

  it('has nothing said to be old while there is no host to count', async () => {
    const { answers } = await openLive('/', { [HOSTS]: hang }, role);
    answers[SUMMARIES.operation] = forbidden;
    await pass(31 * SECOND);
    expect(said(INFRASTRUCTURE)).toContain('No data yetNo answer yet from the host list.');
    expect(oldLines()).toEqual([]);
  });
});

describe.each(BOTH)('a pack that gives something else than its summary, as %s', (role) => {
  it.each(COUNTED_FROM)(
    'is not said to be silent: %s',
    async (pack, url, without: readonly string[]) => {
      await openLive('/', { [url]: webPage }, role);
      await pass(31 * SECOND);
      const sentence = `${pack} answered something BBUI cannot read.`;
      expect(screen.getByRole('alert')).toHaveTextContent(`${pack} has given no answer BBUI can`);
      expectNote(pack, sentence);
      for (const label of COUNTS) {
        expect(said(label)).toBe(
          without.includes(label) ? `${label}No data yet${sentence}` : SAID[label]
        );
      }
    }
  );
});

it('leaves a silence of the packs that answered to the banner', OUTAGE, async () => {
  const { answers } = await openLive('/');
  Object.assign(answers, PACKS_DOWN);
  await pass(62 * SECOND);
  expect(screen.getAllByRole('alert').map((line) => line.textContent)).toEqual(
    ['Supervision', 'Operation', 'Slurm'].map((name) => `${name} has not answered`)
  );
  // Not old yet: they keep what they had.
  for (const label of COUNTS) expect(said(label)).toBe(SAID[label]);
});

describe('what happened, for a pack that gives no summary', () => {
  it.each([
    ['refuses the account', forbidden, 'Your account cannot read Operation.'],
    ['is down', down, 'The tool does not answer'],
  ])('say why when it %s', async (_, answer, reason) => {
    // With no job of Slurm and no alert either, the list is empty.
    const none = { [SLURM_JOBS]: noJobs, [ALERTS]: () => json([]) };
    await openLive('/', { ...none, [SUMMARIES.operation]: answer });
    await pass(40 * SECOND);
    expect(happened()).toHaveTextContent(`No data yet${reason}`);
  });
});

describe.each(BOTH)('a Supervision silent since the page opened, as %s', (role) => {
  const silent = { [SUMMARIES.supervision]: down };

  it('counts no host OK, and watches only those another pack puts aside', async () => {
    await openLive('/', silent, role);
    const waiting = 'No answer yet from Supervision.';
    expect(said(INFRASTRUCTURE)).toContain(`${INFRASTRUCTURE}No data yet${waiting}`);
    // Slurm alone says these.
    expect(said(COMPUTE)).toContain(COMPUTE_SAID);
    expect(said(RUNNING)).toContain(JOBS_SAID);
    expect(said(ISSUES)).toMatch(new RegExp(`33 nodes.*\\)${waiting}$`));
    // The hosts it says nothing of are not said to be in an unknown state: it has not answered.
    expect(needs()).not.toHaveTextContent('unknown state');
    for (const name of ['c330', 'c017', 'c212']) expect(watched(role, name)).toBeInTheDocument();
    for (const name of ['c018', 'g042', 'mg1']) expect(watched(role, name)).toBeNull();
    expect(seeAll()).toHaveAccessibleName('See all 3');
    expect(seeAll()).toHaveAttribute('href', '/hosts?state=error,maintenance');
    expect(sidebarLink('No host data yet')).toBeNull();
    // The palette lists no host for a viewer.
    if (role === 'viewer') return;
    palette('c018');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^c018r01$/);
  });

  it(
    'is said not to answer for as long as it does not, and all comes back with it',
    async () => {
      const { answers } = await openLive('/', silent, role);
      // One failure says nothing yet: the second in a row does, and it goes on being said.
      expect(screen.queryByRole('alert')).toBeNull();
      // After the second failure, then after the third.
      for (let failures = 2; failures <= 3; failures++) {
        await pass(31 * SECOND);
        expect(screen.getByRole('alert')).toHaveTextContent('Supervision has not answered');
        expect(serviceRow('Supervision')).toHaveTextContent(/down, \d+ (s|min)/);
        expect(said(INFRASTRUCTURE)).toContain('No data yetThe tool does not answer');
        expect(said(COMPUTE)).toContain(COMPUTE_SAID);
      }
      answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
      await pass(31 * SECOND);
      expect(screen.queryByText(/has not answered/)).toBeNull();
      expect(said(INFRASTRUCTURE)).toBe(INFRASTRUCTURE_SAID);
      expect(said(ISSUES)).toMatch(/oldest 3 h \d+ \(c018\)$/);
      expect(needing()).toContain('c330');
      expect(seeAll()).toHaveAttribute('href', '/hosts?state=error,unknown,maintenance');
      if (role === 'viewer') return;
      palette('c018');
      expect(screen.getAllByRole('option')[0]).toHaveTextContent('r01, ok');
    },
    OUTAGE_TIMEOUT
  );

  it('or that refuses the account, is said to refuse it', async () => {
    await openLive('/', { [SUMMARIES.supervision]: forbidden }, role);
    const refused = 'Your account cannot read Supervision.';
    expect(said(INFRASTRUCTURE)).toContain(`No data yet${refused}`);
    expect(said(COMPUTE)).toContain(COMPUTE_SAID);
    expect(said(ISSUES)).toMatch(new RegExp(`\\)${refused}$`));
    expect(watched(role, 'c330')).toBeInTheDocument();
    expect(watched(role, 'c018')).toBeNull();
  });
});

describe.each(BOTH)('a site with no pack at all, as %s', (role) => {
  it('has no count of the hosts OK, and awaits no pack', async () => {
    await openLive('/', { ...SUPERVISION_ONLY, [SUMMARIES.supervision]: absent }, role);
    // With no hole after them.
    expect(labels()).toEqual([ISSUES, FIRING]);
    expect(said(ISSUES)).toContain(`${ISSUES}33 nodes`);
    expect(needs()).not.toHaveTextContent('unknown state');
    expect(screen.queryByText('Watch list')).toBeNull();
    expect(document.body).not.toHaveTextContent(
      /(No data yet|No answer yet) from (Supervision|Operation|Slurm)|HTTP 404/
    );
    expect(layers()).toEqual(['Federated', 'Alerts']);
  });
});

describe('the services of a live site after a time when nobody asked', () => {
  const MINUTE = 60 * SECOND;
  /** Every tool and pack takes 10 s, but Alertmanager, which a hidden tab goes on reading. */
  const slowDown = (answers: Record<string, Answer>) => {
    for (const url of [HOSTS, ...Object.values(SUMMARIES), PENDING, AUDIT_LINES]) {
      const answer = answers[url]!;
      answers[url] = async (...asked) => {
        await new Promise((resolve) => setTimeout(resolve, 10 * SECOND));
        return answer(...asked);
      };
    }
  };
  const expectNoFault = () => {
    expect(servicesWord()).toHaveTextContent('6 services OK');
    expect(screen.queryByRole('alert')).toBeNull();
  };

  it('are not at fault when a hidden tab comes back, before a new answer', OUTAGE, async () => {
    const { answers, hide } = await openLive('/');
    act(() => hide(true));
    await pass(10 * MINUTE);
    slowDown(answers);
    act(() => hide(false));
    for (let s = 0; s < 60; s += 5) {
      expectNoFault();
      await pass(5 * SECOND);
    }
  });

  it('are not at fault when the machine wakes, before a new answer', OUTAGE, async () => {
    const { answers } = await openLive('/');
    await pass(5 * SECOND);
    slowDown(answers);
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    for (let s = 0; s < 60; s += 5) {
      await pass(5 * SECOND);
      expectNoFault();
    }
  });

  it('are old once the first question has failed, then down', OUTAGE, async () => {
    const { answers, hide } = await openLive('/');
    act(() => hide(true));
    await pass(10 * MINUTE);
    Object.assign(answers, PROMETHEUS_DOWN);
    act(() => hide(false));
    await pass(SECOND);
    expect(screen.getByRole('alert')).toHaveTextContent('Prometheus gives old data');
    await pass(20 * SECOND);
    expect(screen.getByRole('alert')).toHaveTextContent('Prometheus has not answered');
    expect(servicesWord()).toHaveTextContent('5 of 6 services OK');
  });
});

it('tells a screen reader of an outage once, whatever the pages opened', OUTAGE, async () => {
  const { answers, router } = await openLive('/', { [PENDING]: down });
  await pass(20 * SECOND);
  const SILENT = 'Prometheus has not answered';
  /** The other alerts are a toast, or a chart that lacks its data. */
  const announced = () =>
    screen.queryAllByRole('alert').filter(({ textContent }) => textContent === SILENT);
  expect(announced()).toHaveLength(1);
  for (const path of ['/hosts', '/']) {
    await act(() => router.navigate(path));
    expect(screen.getByText(SILENT)).toBeVisible();
    expect(announced()).toEqual([]);
  }
  // Again when it comes back.
  answers[PENDING] = () => json(firing());
  await pass(31 * SECOND);
  expect(screen.queryByText(SILENT)).toBeNull();
  answers[PENDING] = down;
  await pass(40 * SECOND);
  expect(announced()).toHaveLength(1);
});

describe('the map of a live site', () => {
  it('falls back to Federated when the pack of the layer picked goes away', OUTAGE, async () => {
    const { answers } = await openLive('/');
    layer('power');
    answers[SUMMARIES.operation] = absent;
    // Two 404 in a row, 30 s apart.
    await pass(62 * SECOND);
    expect(layers()).toEqual(['Federated', 'Supervision', 'Slurm', 'Alerts']);
    expect(screen.getByRole('combobox', { name: 'Map layer' })).toHaveValue('fed');
    expect(map()).toHaveTextContent('the most important state given by the packs');
  });
});

describe.each(BOTH)('the general state without a pack that does not answer, as %s', (role) => {
  const drained = { c018: { state: 'maintenance', text: 'drained: [jdoe] DIMM swap' } } as const;
  const LEFT_OUT = /Not on the map: [^.]*\./;

  it(
    'takes the word of the other packs, and names it on the map',
    async () => {
      const { answers } = await openLive(
        '/',
        { [SUMMARIES.slurm]: () => json(summaryNow('slurm', drained)) },
        role
      );
      expect(host('c018')).toHaveAccessibleName('c018, Maintenance');
      expect(map()).not.toHaveTextContent('Not on the map');
      answers[SUMMARIES.slurm] = down;
      // Two failures, then three refresh periods of the pack: its data is old.
      for (const [wait, compute] of [
        [62, '2 / 53 out of production'],
        [90, 'StaleSlurm data is stale'],
      ] as const) {
        await pass(wait * SECOND);
        expect(host('c018')).toHaveAccessibleName('c018, OK');
        expect(host('c017')).toHaveAccessibleName('c017, Error');
        expect(said(COMPUTE)).toBe(`${COMPUTE}${compute}`);
        expect(said(INFRASTRUCTURE)).toBe(INFRASTRUCTURE_SAID);
        expect(map()).toHaveTextContent('Not on the map: Slurm (unavailable).');
        // In the place of the line under the title: one more would push the page past the window.
        expect(map()).not.toHaveTextContent('the most important state given by the packs');
      }
      layer('slurm');
      expect(host('c018')).toHaveAccessibleName('c018, Unknown or old data');
      expect(map()).not.toHaveTextContent('Not on the map');
      layer('fed');
      answers[SUMMARIES.slurm] = () => json(summaryNow('slurm', drained));
      await pass(31 * SECOND);
      expect(host('c018')).toHaveAccessibleName('c018, Maintenance');
      expect(map()).not.toHaveTextContent('Not on the map');
      expect(map()).toHaveTextContent('the most important state given by the packs');
    },
    OUTAGE_TIMEOUT
  );

  it('names every pack left out, and never Supervision', async () => {
    await openLive('/', { ...PACKS_DOWN, [SUMMARIES.operation]: forbidden }, role);
    // One failure of Slurm says nothing yet.
    expect(map().textContent).toMatch('Not on the map: Operation (unavailable).');
    await pass(31 * SECOND);
    expect(LEFT_OUT.exec(map().textContent)?.[0]).toBe(
      'Not on the map: Operation and Slurm (unavailable).'
    );
  });

  it('names none before there is a map', async () => {
    await openLive('/', { [HOSTS]: down, [SUMMARIES.slurm]: down }, role);
    await pass(31 * SECOND);
    expect(map()).not.toHaveTextContent('Not on the map');
  });

  it('names none that is not installed', async () => {
    await openLive('/', SUPERVISION_ONLY, role);
    await pass(31 * SECOND);
    expect(map()).not.toHaveTextContent('Not on the map');
  });
});

describe.each(BOTH)('a site with Slurm only, as %s', (role) => {
  it('draws what Slurm says, and nothing of the other packs', async () => {
    await openLive('/', { [SUMMARIES.supervision]: absent, [SUMMARIES.operation]: absent }, role);
    for (const name of ['Supervision', 'Operation']) {
      expectNote(name, 'Not installed on this site');
    }
    expect(layers()).toEqual(['Federated', 'Slurm', 'Alerts']);
    expect(said(COMPUTE)).toContain(COMPUTE_SAID);
    // mg1 is not a Slurm node, so nothing says how it is.
    expect(said(INFRASTRUCTURE)).toBe(`${INFRASTRUCTURE}0 / 11 in an unknown state`);
    expect(seeAll()).toHaveAccessibleName('See all 3');
    if (role === 'viewer') return expect(happenedTitle()).toBeNull();
    expect(happened()).toHaveTextContent('c[211-212]');
  });
});

describe('the watch list before the host list has answered', () => {
  const ok = { state: 'ok', text: 'ok' } as const;
  const allOk = {
    [SUMMARIES.supervision]: () =>
      json(summaryNow('supervision', { c017: ok, c212: ok, c330: ok })),
    [SUMMARIES.operation]: () => json(summaryNow('operation', { c330: { ...ok, text: 'on' } })),
    [SUMMARIES.slurm]: () =>
      json(summaryNow('slurm', { c017: { ...ok, text: 'idle' }, c212: { ...ok, text: 'idle' } })),
  };

  it('says it has no data, and goes once every host is known to be OK', OUTAGE, async () => {
    const { answers } = await openLive('/', { ...allOk, [HOSTS]: down });
    await pass(40 * SECOND);
    expect(sidebarLink('No host data yet')).toBeInTheDocument();
    answers[HOSTS] = () => json(hosts);
    await pass(31 * SECOND);
    expect(said(COMPUTE)).toContain('5 / 5all in production');
    expect(said(INFRASTRUCTURE)).toContain(INFRASTRUCTURE_SAID);
    expect(screen.queryByText('Watch list')).toBeNull();
  });
});

describe('what needs someone, on a live site', () => {
  const idle = { state: 'ok', text: 'idle' } as const;
  const ok = { state: 'ok', text: 'ok' } as const;
  /** Every pack and Alertmanager answer, and there is nothing to do. */
  const quiet: Record<string, Answer> = {
    [ALERTS]: () => json([]),
    [SUMMARIES.supervision]: () =>
      json(summaryNow('supervision', { c017: ok, c212: ok, c330: ok })),
    [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle, c212: idle })),
  };
  const NO_ISSUE = `${ISSUES}0no issue`;
  const ofHosts = (asked: string[]) =>
    asked.filter((path) => path.startsWith(`${SUPERVISION_HOSTS}/`));

  it.each(BOTH)('is the open issues and the maintenances, as %s', async (role) => {
    await openLive('/', {}, role);
    expect(said(ISSUES)).toBe(`${ISSUES}33 nodes, oldest 3 h 55 (c018)`);
    // The details are not read here: no start to give.
    expect(rowOf('c212')).toHaveTextContent(/^Maintenancec212—unknownMaintenanceIn maintenance/);
    expect(newsWindow()).toHaveAccessibleName('New in the last 24 hours');
    // They come with the actions and the plans.
    expect(main()).not.toHaveTextContent(/Back in production|Next plan|Plan running/i);
    expect(document.body).not.toHaveTextContent(/Demo(?!Host)/);
  });

  it('leads to Operations from its tile, which the keyboard reaches', async () => {
    const { router } = await openLive('/');
    const link = within(tile(ISSUES)).getByRole('link');
    act(() => link.focus());
    expect(link).toHaveFocus();
    expect(link.tabIndex).toBe(0);
    // What Enter does on a link that has the focus.
    fireEvent.click(link);
    expect(router.state.location).toMatchObject({
      pathname: '/operations',
      search: '?stage=detected',
    });
  });

  it('has the nodes in maintenance, whatever Now has read of them', async () => {
    const by = { c212: 'jdoe', c401: 'jdoe', c402: 'alice' };
    const { router } = await openLive('/', maintenances(by));
    expect(rowOf('c[212,401-402] (3)')).toHaveTextContent('—unknown');
    // Now has a row for each maintenance: the list does not know how many.
    const toNow = () => within(needs()).getByRole('link', { name: /Operations$/ });
    expect(toNow()).toHaveAccessibleName('Operations');
    await act(() => router.navigate('/operations'));
    await pass(5 * SECOND);
    await act(() => router.navigate('/'));
    await pass(SECOND);
    expect(rowOf('c[212,401] (2)')).toHaveTextContent('30 min');
    expect(rowOf('c402')).toHaveTextContent('30 min');
    expect(toNow()).toHaveAccessibleName(`All ${rows().length} in Operations`);
  });

  it('leads from the nodes in maintenance to all of them in Now', async () => {
    const by = { c212: 'jdoe', c401: 'jdoe', c402: 'alice' };
    const { router } = await openLive('/', maintenances(by));
    fireEvent.click(rowOf('c[212,401-402] (3)')!);
    expect(router.state.location).toMatchObject({
      pathname: '/operations',
      search: '?stage=maintenance',
    });
  });

  it('keeps them while the worker of Supervision is stuck, and says that its data is old', async () => {
    const site = maintenances({ c212: 'jdoe', c401: 'jdoe', c402: 'alice' });
    const stuck = oldPass(site[SUMMARIES.supervision]);
    await openLive('/', { ...site, [SUMMARIES.supervision]: stuck });
    expect(rowOf('c[212,401-402] (3)')).toHaveTextContent('In maintenance');
    expect(said(ISSUES)).toMatch(/22 nodes.*\)Supervision data is stale$/);
    // What it said of the others is not that they are well.
    expect(said(INFRASTRUCTURE)).toContain('0 / 32 in maintenance, 1 in an unknown state');
    expect(needs()).toHaveTextContent('2 nodes in an unknown state: g042,mg1');
  });

  it('has since when a node is in maintenance once Now has read it', async () => {
    const detail = { [routesOf('c212').detail]: () => json(hostDetail('c212', 'jdoe')) };
    const { router } = await openLive('/operations', detail);
    await act(() => router.navigate('/'));
    await pass(SECOND);
    expect(rowOf('c212')).toHaveTextContent('30 min');
  });

  it.each([
    ['Alertmanager', { [ALERTS]: hang }, INFRASTRUCTURE_SAID],
    ['Supervision', { [SUMMARIES.supervision]: hang }, null],
    ['Slurm', { [SUMMARIES.slurm]: hang }, null],
    ['the host list', { [HOSTS]: hang }, null],
  ])('gives no zero while %s is still to answer', async (source, waiting, infrastructure) => {
    await openLive('/', { ...quiet, ...waiting });
    const none = `No data yetNo answer yet from ${source}.`;
    expect(said(ISSUES)).toBe(`${ISSUES}${none}`);
    expect(said(INFRASTRUCTURE)).toBe(infrastructure ?? `${INFRASTRUCTURE}${none}`);
    expect(needs()).toHaveTextContent(`No data yet from ${source}No answer yet from ${source}.`);
    expect(main()).not.toHaveTextContent(/no issue|Nothing needs anyone|No new issue/);
    expect(queryCounter()).toBeNull();
  });

  describe('once a source goes quiet', () => {
    // c212 stays drained.
    const drain = { [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle })) };

    it.each<[string, string, Record<string, Answer>, Record<string, Answer>]>([
      ['Slurm', 'is down', drain, { [SUMMARIES.slurm]: down }],
      [
        'Supervision',
        'is stuck',
        {},
        { [SUMMARIES.supervision]: oldPass(quiet[SUMMARIES.supervision]) },
      ],
      ['Alertmanager', 'is down', {}, ALERTMANAGER_DOWN],
      ['Alertmanager', 'refuses the account', {}, { [ALERTS]: forbidden }],
    ])(
      'gives no zero: %s %s',
      async (source, _, first, then) => {
        const { answers } = await openLive('/', { ...quiet, ...first });
        Object.assign(answers, then);
        await pass(130 * SECOND);
        expect(said(ISSUES)).toBe(`${ISSUES}Stale${source} data is stale`);
        expect(needs()).toHaveTextContent(`${source} has no fresh data since`);
        expect(main()).not.toHaveTextContent(/no issue|Nothing needs anyone|No new issue/);
        expect(newsCounter()).toHaveTextContent('News not known');
      },
      OUTAGE_TIMEOUT
    );

    it(
      'keeps its zero on the return to a hidden tab, until it has been silent twice',
      async () => {
        const { answers, hide } = await openLive('/', quiet);
        act(() => hide(true));
        // In short steps: act takes the many frames of a chart's animation for a loop of updates.
        for (let i = 0; i < 30; i++) await pass(10 * SECOND);
        Object.assign(answers, PACKS_DOWN);
        act(() => hide(false));
        const lines: [string, boolean][] = [];
        for (let s = 0; s <= 45; s++) {
          const isEmpty = within(needs()).queryByText('Nothing needs anyone') !== null;
          lines.push([said(ISSUES), isEmpty]);
          await pass(SECOND);
        }
        const last = lines.map(([text]) => text).lastIndexOf(NO_ISSUE);
        // The list says it for as long as the tile does.
        for (const [i, line] of lines.entries()) {
          expect(line).toEqual(
            i <= last ? [NO_ISSUE, true] : [`${ISSUES}StaleSlurm data is stale`, false]
          );
        }
        expect(last).toBeGreaterThan(25);
        expect(last).toBeLessThanOrEqual(35);
      },
      OUTAGE_TIMEOUT
    );

    it(
      'keeps what a pack said on the return to a hidden tab, until the pack is asked',
      async () => {
        const { answers, hide } = await openLive('/');
        layer('power');
        const expectKept = () => {
          expect(said(COMPUTE)).toBe(COMPUTE_SAID);
          expect(said(RUNNING)).toBe(JOBS_SAID);
          expect(host('c018')).toHaveAccessibleName('c018, On');
        };
        expectKept();
        act(() => hide(true));
        for (let i = 0; i < 30; i++) await pass(10 * SECOND);
        answers[SUMMARIES.operation] = hang;
        answers[SUMMARIES.slurm] = hang;
        act(() => hide(false));
        await pass(200);
        expectKept();
        await pass(40 * SECOND);
        for (const label of [COMPUTE, RUNNING]) {
          expect(said(label)).toBe(`${label}StaleSlurm data is stale`);
        }
        expect(host('c018')).toHaveAccessibleName('c018, Unknown or old data');
      },
      OUTAGE_TIMEOUT
    );

    it(
      'says that the count is without it',
      async () => {
        const { answers } = await openLive('/');
        expect(main()).not.toHaveTextContent('stale');
        answers[SUMMARIES.slurm] = down;
        await pass(130 * SECOND);
        expect(said(ISSUES)).toMatch(
          /^Issues, nobody on it33 nodes, oldest .+ \(c018\)Slurm data is stale$/
        );
        for (const label of [COMPUTE, RUNNING]) {
          expect(said(label)).toBe(`${label}StaleSlurm data is stale`);
        }
        expect(needing()).toEqual(['c018', 'c017', 'c330', 'c212']);
      },
      OUTAGE_TIMEOUT
    );

    it('says it too of one that never answered', async () => {
      await openLive('/', { [SUMMARIES.slurm]: hang });
      expect(said(ISSUES)).toMatch(
        /^Issues, nobody on it33 nodes, oldest .+ \(c018\)No answer yet from Slurm\.$/
      );
    });
  });

  it(
    "does not say that nobody is on an issue before BBUI's store has answered",
    OUTAGE,
    async () => {
      const { answers } = await openLive('/', { [BOARD]: hang });
      expect(said(ISSUES)).toBe(
        `${ISSUES}No data yet3 issues. 3 nodes, oldest 3 h 55 (c018)No answer yet from BBUI's store.`
      );
      expect(needing()).toEqual(['c018', 'c017', 'c330', 'c212']);
      expect(within(needs()).queryByText('nobody')).toBeNull();
      // Nor what is new since the last visit, which is not known.
      expect(screen.queryByRole('region', { name: /visit|24 hours/ })).toBeNull();
      delete answers[BOARD];
      await pass(60 * SECOND);
      expect(said(ISSUES)).toMatch(/^Issues, nobody on it33 nodes/);
      expect(within(needs()).getAllByText('nobody')).toHaveLength(3);
    }
  );

  it('is nothing once all have answered', async () => {
    await openLive('/', quiet);
    expect(said(ISSUES)).toBe(NO_ISSUE);
    expect(within(needs()).getByText('Nothing needs anyone')).toBeVisible();
  });

  it(
    'asks for no host, whatever is in maintenance',
    async () => {
      const names = Array.from({ length: 100 }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);
      const crowd = maintenances(Object.fromEntries(names.map((n) => [n, 'alice'])));
      const { asked } = await openLive('/', crowd);
      expect(rowOf('c212,n[001-100] (101)')).toBeDefined();
      await pass(3 * 60 * SECOND);
      expect(asked.filter((path) => path === SUMMARIES.supervision).length).toBeGreaterThan(5);
      expect(ofHosts(asked)).toEqual([]);
    },
    OUTAGE_TIMEOUT
  );
});
