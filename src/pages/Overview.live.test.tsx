import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_TOOLS, type OptionalTool } from '../app/mode';
import type { Role } from '../app/role';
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
  tileCells,
  webPage,
} from './fixtures/livePage';

// jsdom has no scrollIntoView, which the palette calls.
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

const main = () => screen.getByRole('main');
const activity = () => screen.getByRole('region', { name: /^Activity/ });
const TILES = [
  'Hosts OK',
  'Firing alerts',
  'CPU allocated',
  'GPU allocated',
  'Cluster power',
  'Power state',
];
/** The tile of a label: as far up as it holds no other. */
function tile(label: string): HTMLElement {
  let node = screen
    .getAllByText(label)
    .find((el) => el.closest('h2') === null && el.closest('a') === null)!;
  // The sparkline of the Power state tile is named "Cluster power".
  const others = TILES.filter(
    (other) => other !== label && !(label === 'Power state' && other === 'Cluster power')
  );
  const alone = (el: HTMLElement) => others.every((other) => !el.textContent.includes(other));
  while (alone(node.parentElement!)) node = node.parentElement!;
  return node;
}
// The tiles of the sources, by name.
const sourceTile = (name: string) =>
  within(screen.getByRole('list', { name: 'Data sources' }))
    .getAllByRole('listitem')
    .find((li) => li.textContent.startsWith(name))!;
/** What only an answer can say. */
const NONE = /(?<!\.)\b0 |No alert is firing|No event yet|No action yet/;

/** For the tests of the tools' power tile: with the Operation pack, the tile is its power state. */
const NO_OPERATION = { [SUMMARIES.operation]: absent };

/** The shell around the page too, for its sidebar. */
const expectNoNone = () => expect(document.body).not.toHaveTextContent(NONE);

describe('the overview of a live site', () => {
  it('draws what Prometheus, Alertmanager, Loki and slurmrestd give', async () => {
    const drain = { pack: 'slurm', action: 'drain', hosts: 'c[017-018]', message: 'DIMM' };
    await openLive('/', {
      [AUDIT_LINES]: () => json(auditAnswer({ ...drain, at: Date.now() - 60_000 })),
    });
    expect(screen.getByText(/^Cluster, 6 hosts\. BlueBanquise packs, /)).toBeVisible();
    expect(tile('Firing alerts')).toHaveTextContent(/2 pending, 1 silenced/);
    expect(tile('CPU allocated')).toHaveTextContent(/50\.0 %1 running, 2 pending jobs/);
    expect(tile('GPU allocated')).toHaveTextContent(/50\.0 %of the Slurm GPUs/);
    expect(within(main()).getByRole('list', { name: 'Firing alerts' })).toHaveTextContent('c212');
    expect(activity()).toHaveTextContent('Audit linec[017-018]2 hosts Slurm by jdoedrain: DIMM');
    expect(sourceTile('Loki')).toHaveTextContent('1 pack event in 24 h');
    expectNoNone();
  });

  describe('the activity', () => {
    it('waits for Loki, under the events of the alerts it has', OUTAGE, async () => {
      const { answers } = await openLive('/', { [AUDIT_LINES]: hang });
      expect(activity()).toHaveTextContent('No data yetNo answer yet from Loki.');
      expectNoNone();
      answers[ALERTS] = () => json([amAlert('NodeDown', { host: 'c017' })]);
      await pass(30 * SECOND);
      expect(within(activity()).getByRole('list')).toHaveTextContent('NodeDown');
      expect(activity()).toHaveTextContent(/No answer yet from Loki\.$/);
      answers[AUDIT_LINES] = down;
      await pass(2 * 60 * SECOND);
      expect(activity()).toHaveTextContent(/The tool does not answer$/);
      expect(document.body).toHaveTextContent('Loki has not answered');
    });

    it('says under its events that a later read was refused', OUTAGE, async () => {
      const at = Date.now() - 60_000;
      const drain = { at, pack: 'slurm', action: 'drain', hosts: 'c017', message: 'DIMM' };
      const { answers } = await openLive('/', { [AUDIT_LINES]: () => json(auditAnswer(drain)) });
      expect(activity()).not.toHaveTextContent('Could not refresh');
      answers[AUDIT_LINES] = forbidden;
      await pass(60 * SECOND);
      expect(activity()).toHaveTextContent(
        /drain: DIMM.*Could not refresh: Your account cannot read Loki\.$/
      );
    });

    it('leaves to the banner a Loki that goes silent after it answered', OUTAGE, async () => {
      const { answers } = await openLive('/');
      answers[AUDIT_LINES] = down;
      await pass(2 * 60 * SECOND);
      expect(activity()).not.toHaveTextContent('Could not refresh');
      expect(document.body).toHaveTextContent('Loki has not answered');
    });

    it('waits for Alertmanager too, whose alerts write events', async () => {
      await openLive('/', { [ALERTS]: hang });
      expect(activity()).toHaveTextContent('No data yetNo answer yet from Alertmanager.');
    });

    it('says that there is no event once both have answered', async () => {
      await openLive('/');
      expect(activity()).toHaveTextContent('No event yet');
      expect(sourceTile('Loki')).toHaveTextContent('No pack event in 24 h');
    });

    it('is not configured on a site without Loki, and nor is its tile', async () => {
      const { urls } = await openLive('/', {}, 'operator', LIVE_DEFAULTS, []);
      expect(activity()).toHaveTextContent(
        'Not configuredThis card needs Loki, which is not configured on this site.'
      );
      expect(sourceTile('Loki')).toHaveTextContent('Not configured');
      expect(urls().filter((url) => url.includes('relay/loki/'))).toEqual([]);
    });
  });

  describe('the jobs under the allocated CPUs', () => {
    const cpu = () => tile('CPU allocated');

    it(
      'say that slurmrestd has not answered, then why, then how many there are',
      OUTAGE,
      async () => {
        const { answers } = await openLive('/', { [BATCH_JOBS]: down });
        expect(cpu()).toHaveTextContent('50.0 %No answer yet from slurmrestd.');
        await pass(30 * SECOND);
        expect(cpu()).toHaveTextContent('50.0 %The tool does not answer');
        answers[BATCH_JOBS] = () => json({ jobs: [] });
        await pass(30 * SECOND);
        expect(cpu()).toHaveTextContent('50.0 %0 running, 0 pending jobs');
      }
    );

    it('stay when a later read is refused, and say so', async () => {
      const { answers } = await openLive('/');
      answers[BATCH_JOBS] = forbidden;
      await pass(30 * SECOND);
      expect(cpu()).toHaveTextContent(
        '1 running, 2 pending jobsCould not refresh: Your account cannot read slurmrestd.'
      );
    });

    it.each<[string, Role, readonly OptionalTool[]]>([
      ['on a site without slurmrestd', 'operator', []],
      ['for a viewer, who does not read them', 'viewer', OPTIONAL_TOOLS],
    ])('are not spoken of %s', async (_, role, tools) => {
      await openLive('/', {}, role, LIVE_DEFAULTS, tools);
      expect(cpu()).toHaveTextContent('50.0 %of the Slurm CPUs');
      expect(cpu()).not.toHaveTextContent(/slurmrestd|jobs/);
    });
  });

  it('hides from a viewer what it hides in the demo', async () => {
    await openLive('/', {}, 'viewer');
    expect(tile('Hosts OK')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Activity' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Recent actions' })).toBeNull();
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
    expect(screen.getByText(/^Cluster\. BlueBanquise packs, /)).toBeVisible();
    expect(tile('Firing alerts')).toHaveTextContent(/No dataNo answer yet from Alertmanager\.$/);
    expect(screen.getByRole('link', { name: 'View all' })).toBeVisible();
    expectNoNone();
  });

  it('states nothing with every tool down', async () => {
    await openLive('/', ALL_DOWN);
    await pass(40 * SECOND);
    expect(tile('CPU allocated')).toHaveTextContent('The tool does not answer');
    expectNoNone();
  });

  it('says no data for the alerts while only Prometheus answers', async () => {
    await openLive('/', ALERTMANAGER_DOWN);
    expect(tile('Firing alerts')).toHaveTextContent('No data');
    expect(tile('CPU allocated')).toHaveTextContent('50.0 %');
    expect(main()).toHaveTextContent('No data yetNo answer yet from Alertmanager.');
    expectNoNone();
  });

  it.each([
    ['a 404', notFound, 'Alertmanager answered HTTP 404.'],
    ['a web page', webPage, 'Alertmanager answered something BBUI cannot read.'],
  ])('says what Alertmanager answered when that is %s', async (_, answer, sentence) => {
    await openLive('/', { [ALERTS]: answer });
    expect(tile('Firing alerts')).toHaveTextContent(`No data${sentence}`);
    expect(main()).toHaveTextContent(`No data yet${sentence}`);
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
    expect(tile('Firing alerts')).toHaveTextContent(new RegExp(`^Firing alerts3.*${SAID}`));
    // The tile, and the list that keeps its alerts.
    expect(screen.getAllByText(SAID)).toHaveLength(2);
    const list = within(main()).getByRole('list', { name: 'Firing alerts' });
    expect(list).toHaveTextContent('c212');
    expect(list.parentElement).toHaveTextContent(SAID);
    expect(screen.queryByText(/has not answered/)).toBeNull();
    answers[ALERTS] = () => json([]);
    await pass(31 * SECOND);
    expect(document.body).not.toHaveTextContent(/Could not refresh/);
  });

  it('leaves an outage of Alertmanager to the banner', async () => {
    const { answers } = await openLive('/');
    Object.assign(answers, ALERTMANAGER_DOWN);
    await pass(40 * SECOND);
    expect(screen.getByText(/has not answered/)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/Could not refresh/);
  });

  it('counts no pending alert while only Alertmanager answers', async () => {
    await openLive('/', { ...PROMETHEUS_DOWN, [AUDIT_LINES]: hang });
    expect(tile('Firing alerts')).toHaveTextContent(/3.*1 silenced/);
    expect(tile('Firing alerts')).not.toHaveTextContent('pending');
    expectNoNone();
  });

  it('has the number of alerts and their list while the silences have not answered', async () => {
    await openLive('/', { [SILENCES]: down });
    expect(tile('Firing alerts')).toHaveTextContent(/3.*2 pending, 1 silenced/);
    expect(within(main()).getByRole('list', { name: 'Firing alerts' })).toBeVisible();
  });

  it('says that no alert is firing once Alertmanager has said so', async () => {
    await openLive('/', { [ALERTS]: () => json([]), [PENDING]: () => json(firing()) });
    expect(main()).toHaveTextContent('No alert is firing');
    expect(tile('Firing alerts')).toHaveTextContent('0 pending, 0 silenced');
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

    it('now, keeps the CPU and the GPU tiles with their past, and says so', async () => {
      await openLive('/', { ...NO_OPERATION, [RANGE]: stopped((seconds) => seconds <= 30) });
      for (const label of ['CPU allocated', 'GPU allocated']) {
        expect(tile(label)).toHaveTextContent(/—No sample now/);
        expect(within(tile(label)).getByRole('img', { name: /^.PU allocated, / })).toBeVisible();
      }
      expect(tile('Cluster power')).not.toHaveTextContent('No sample');
      // On hold, "now" is not the instant the tiles show.
      fireEvent.click(screen.getByRole('button', { name: /pause/i }));
      await pass(SECOND);
      expect(tile('CPU allocated')).toHaveTextContent(/—No sample(?! now)/);
    });

    it('over the whole range either, takes the site for one with no GPU', async () => {
      await openLive('/', { ...NO_OPERATION, [RANGE]: stopped(() => true) });
      expect(tile('CPU allocated')).toHaveTextContent(/—No sample now/);
      expect(screen.queryByText('GPU allocated')).toBeNull();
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
      const { answers } = await openLive('/', NO_OPERATION);
      expect(within(tile('CPU allocated')).getByText('now')).toBeInTheDocument();
      answers[url] = refuse;
      for (let s = 0; s < 80; s += 5) {
        await pass(5 * SECOND);
        expect(document.body).not.toHaveTextContent(/Could not refresh/);
      }
      expectOnlyTheBanner();
      expect(tile('CPU allocated')).toHaveTextContent('50.0 %');
      expect(tile('Cluster power')).toHaveTextContent('532.0 kW');
      // The sparkline has stopped.
      expect(within(tile('CPU allocated')).queryByText('now')).toBeNull();
    });

    it('states nothing for a tile that never had an answer', async () => {
      await openLive('/', { [RANGE]: refuse });
      for (let s = 0; s < 40; s += 5) {
        expectOnlyTheBanner();
        for (const label of ['CPU allocated', 'GPU allocated']) {
          expect(tile(label)).toHaveTextContent('—');
          expect(tile(label)).not.toHaveTextContent(/\d/);
        }
        // The refusal stops the reads before Operation has answered.
        expect(tile('Power state')).toHaveTextContent('No dataNo answer yet from Operation.');
        expect(tile('Power state')).not.toHaveTextContent(/\d/);
        await pass(5 * SECOND);
      }
    });
  });

  describe('when Prometheus rejects the first question of a tile', () => {
    // The headline asks the last 30 s, the sparkline the range of the page.
    const rejecting =
      (rejects: (seconds: number) => boolean): Answer =>
      (query, signal) =>
        rejects(Number(query.get('end')) - Number(query.get('start')))
          ? json(error422, 422)
          : flat(0.5)(query, signal);

    it.each([
      ['both', () => true],
      ['the headline', (seconds: number) => seconds <= 30],
      ['the sparkline', (seconds: number) => seconds > 30],
    ])('gives its sentence on the tile, and no banner: %s', async (_, rejects) => {
      await openLive('/', { ...NO_OPERATION, [RANGE]: rejecting(rejects) });
      for (const label of ['CPU allocated', 'GPU allocated', 'Cluster power']) {
        expect(tile(label)).toHaveTextContent('No data');
        expect(tile(label)).toHaveTextContent(`The query failed${error422.error}`);
      }
      await pass(31 * SECOND);
      expect(screen.queryByText(/has not answered/)).toBeNull();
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
      /No notificationAlerts show up here\.$/
    );
  });

  it('promises them in the bell once the packs give theirs', async () => {
    await openLive('/');
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toHaveTextContent(
      /No notificationAlerts and finished jobs show up here\.$/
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
const recent = () => screen.queryByRole('heading', { name: 'Recent actions' });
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

  it('counts the hosts and their power, and lists those that need a look', async () => {
    await openLive('/', {}, role);
    expect(tile('Hosts OK')).toHaveTextContent('3 / 6');
    expect(tile('Hosts OK')).toHaveTextContent('3 need a look');
    expect(tileCells()).toHaveLength(5);
    expect(tile('Power state')).toHaveTextContent('4 on1 off, 1 BMC not answering');
    expect(sourceTile('Supervision')).toHaveTextContent('3 ok, 2 error, 1 maintenance');
    expect(layers()).toEqual(['Federated', 'Supervision', 'Power', 'Slurm', 'Alerts']);
    expect(host('c330')).toHaveAccessibleName('c330, Error');
    expect(screen.getByText('Watch list')).toBeInTheDocument();
    expect(screen.getByText('See all 3')).toBeInTheDocument();
    if (!operates) return expect(recent()).toBeNull();
    const card = recent()!.parentElement!;
    expect(card).toHaveTextContent(
      'Jobs of the Operation and Slurm packs, with who asked for them'
    );
    expect(screen.getByRole('table', { name: 'Recent actions' })).toHaveTextContent('c[211-212]');
  });

  it('shows a site with Supervision only as that', async () => {
    await openLive('/', SUPERVISION_ONLY, role);
    for (const name of ['Operation', 'Slurm']) {
      const li = sourceTile(name);
      expect(li).toHaveTextContent(new RegExp(`^${name}Not installed on this site$`));
      expect(within(li).queryByRole('button')).toBeNull();
    }
    expect(within(sourceTile('Supervision')).getByRole('button', { name: 'Hosts' })).toBeVisible();
    expect(screen.queryByText('Power state')).toBeNull();
    expect(tile('Cluster power')).toHaveTextContent(/532\.0 kWsum of the BMC readings/);
    expect(layers()).toEqual(['Federated', 'Supervision', 'Alerts']);
    expect(tile('Hosts OK')).toHaveTextContent('3 / 6');
    expect(recent()).toBeNull();
    expect(sidebarLink('Slurm')).toBeNull();
  });

  it('states nothing of the hosts with every pack down since the page opened', async () => {
    await openLive('/', PACKS_DOWN, role);
    await pass(40 * SECOND);
    expect(tile('Hosts OK')).toHaveTextContent('No data yetThe tool does not answer');
    expect(tile('Power state')).toHaveTextContent('No dataThe tool does not answer');
    for (const name of ['Supervision', 'Operation', 'Slurm']) {
      expect(sourceTile(name)).not.toHaveTextContent(/OK|Not installed/);
    }
    layer('sup');
    expect(host('c017')).toHaveAccessibleName('c017, No data yet');
    expect(map()).not.toHaveTextContent('Never probed');
    layer('slurm');
    expect(host('c017')).toHaveAccessibleName('c017, Unknown or old data');
    expect(sidebarLink('No host data yet')).toBeInTheDocument();
    expect(screen.queryByText(/^See all/)).toBeNull();
    // No element of the page says any of these: the tiles of the tools that answer keep their "OK".
    for (const text of ['None', 'Never probed', '0 need a look', 'No action yet']) {
      expect(within(main()).queryByText(text)).toBeNull();
    }
    expect(main()).not.toHaveTextContent(/Never probed|0 need a look|No action yet/);
    if (!operates) return expect(recent()).toBeNull();
    expect(screen.getByText('No data yet from Operation')).toBeVisible();
  });

  // A pack that has just started: its summary names no host yet.
  const started = () => json({ ...summaryNow('slurm'), hosts: {} });

  it('calls no host out of Slurm while the summary of Slurm names none', async () => {
    await openLive('/', { [SUMMARIES.slurm]: started }, role);
    layer('slurm');
    expect(host('c017')).toHaveAccessibleName('c017, Unknown or old data');
    expect(map()).toHaveTextContent('Not a Slurm node 0');
  });

  it('says on the tile of a pack that the account cannot read it', async () => {
    await openLive('/', { [SUMMARIES.supervision]: forbidden }, role);
    expect(sourceTile('Supervision')).toHaveTextContent('Your account cannot read Supervision.');
    layer('sup');
    expect(host('c017')).toHaveAccessibleName('c017, No data yet');
  });

  it('says no data on the alerts layer while Alertmanager has never answered', async () => {
    await openLive('/', ALERTMANAGER_DOWN, role);
    layer('alerts');
    expect(host('c212')).toHaveAccessibleName('c212, No data yet');
    expect(map()).not.toHaveTextContent('No alert');
  });

  it('counts no power state before the host list has answered', async () => {
    await openLive('/', { [HOSTS]: hang }, role);
    expect(tile('Hosts OK')).toHaveTextContent('No data yetNo answer yet from the host list.');
    expect(tile('Power state')).toHaveTextContent('No dataNo answer yet from the host list.');
  });
});

describe('the recent actions of a live site', () => {
  const none = () => json({ jobs: [] });

  it.each([
    [
      'both job lists',
      { [OPERATION_JOBS]: none, [SLURM_JOBS]: none },
      'No action yetJobs of the Operation and Slurm packs show up here once someone runs one.',
    ],
    [
      'the one pack that is installed',
      { [SUMMARIES.slurm]: absent, [OPERATION_JOBS]: none },
      'No action yetJobs of the Operation pack show up here once someone runs one.',
    ],
  ])('says that there is no action once it has heard from %s', async (_, answers, text) => {
    await openLive('/', answers);
    expect(main()).toHaveTextContent(text);
  });

  it.each([
    ['the list of Slurm', { [OPERATION_JOBS]: none, [SLURM_JOBS]: down }, 'Slurm'],
    ['Slurm, alone', { [SUMMARIES.operation]: absent, [SUMMARIES.slurm]: down }, 'Slurm'],
  ])('waits for %s', async (_, answers, pack) => {
    await openLive('/', answers);
    expect(screen.getByText(`No data yet from ${pack}`)).toBeVisible();
    expect(screen.queryByText('No action yet')).toBeNull();
  });

  it('says that the jobs are refused while the summary of Slurm names no host', async () => {
    await openLive('/', {
      [SUMMARIES.slurm]: () => json({ ...summaryNow('slurm'), hosts: {} }),
      [OPERATION_JOBS]: none,
      [SLURM_JOBS]: forbidden,
    });
    expect(main()).toHaveTextContent('No data yet from SlurmYour account cannot read Slurm.');
  });

  it('shows the jobs of the pack that answered', async () => {
    await openLive('/', { [SLURM_JOBS]: down });
    expect(screen.getByRole('table', { name: 'Recent actions' })).toHaveTextContent('c212');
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

describe.each(BOTH)('a pack that refuses the account, as %s', (role) => {
  it('is not said to be silent by the power state', async () => {
    await openLive('/', { [SUMMARIES.operation]: forbidden }, role);
    expect(tile('Power state')).toHaveTextContent('No dataYour account cannot read Operation.');
    expect(main()).not.toHaveTextContent('has not answered');
  });

  it.each([
    ['Supervision', SUMMARIES.supervision],
    ['Operation', SUMMARIES.operation],
    ['Slurm', SUMMARIES.slurm],
  ])('has the count of the hosts said to be old, once it is %s', async (pack, url) => {
    const { answers } = await openLive('/', {}, role);
    expect(tile('Hosts OK')).not.toHaveTextContent('Could not refresh');
    answers[url] = forbidden;
    await pass(31 * SECOND);
    expect(tile('Hosts OK')).toHaveTextContent(
      `3 / 63 need a lookCould not refresh: Your account cannot read ${pack}.`
    );
  });
});

describe.each(BOTH)('an Operation that refuses the account after it answered, as %s', (role) => {
  const COUNTS = '4 on1 off, 1 BMC not answering';
  const REFUSED = 'Could not refresh: Your account cannot read Operation.';
  /** What the Power state tile says is old, line by line. */
  const oldLines = () =>
    within(tile('Power state'))
      .queryAllByText(/^Could not refresh/)
      .map((line) => line.textContent);

  it('has its power state said to be old', async () => {
    const { answers } = await openLive('/', {}, role);
    expect(oldLines()).toEqual([]);
    answers[SUMMARIES.operation] = forbidden;
    await pass(31 * SECOND);
    expect(tile('Power state')).toHaveTextContent(`${COUNTS}${REFUSED}`);
    expect(oldLines()).toEqual([REFUSED]);
  });

  it('has it said apart from the curve that could not refresh either', OUTAGE, async () => {
    const { answers } = await openLive('/', {}, role);
    answers[RANGE] = () => json(error422, 422);
    // The curve of the power is asked again every minute.
    await pass(61 * SECOND);
    const curve = `Could not refresh: ${error422.error}`;
    expect(oldLines()).toEqual([curve]);
    answers[SUMMARIES.operation] = forbidden;
    await pass(31 * SECOND);
    // Under the counts first, then the curve: two lines, each once.
    expect(tile('Power state')).toHaveTextContent(`${COUNTS}${REFUSED}${curve}`);
    expect(oldLines()).toEqual([REFUSED, curve]);
  });

  it('has nothing said to be old while there is no host to count', async () => {
    const { answers } = await openLive('/', { [HOSTS]: hang }, role);
    answers[SUMMARIES.operation] = forbidden;
    await pass(31 * SECOND);
    expect(tile('Power state')).toHaveTextContent('No dataNo answer yet from the host list.');
    expect(oldLines()).toEqual([]);
  });
});

describe.each(BOTH)('a pack that gives something else than its summary, as %s', (role) => {
  it('is not said to be silent by the power state', async () => {
    await openLive('/', { [SUMMARIES.operation]: webPage }, role);
    await pass(31 * SECOND);
    const sentence = 'Operation answered something BBUI cannot read.';
    expect(screen.getByRole('alert')).toHaveTextContent('Operation has given no answer BBUI can');
    expect(tile('Power state')).toHaveTextContent(`No data${sentence}`);
  });
});

it('leaves a silence of the packs that answered to the banner', OUTAGE, async () => {
  const { answers } = await openLive('/');
  Object.assign(answers, PACKS_DOWN);
  await pass(62 * SECOND);
  expect(screen.getByRole('alert')).toHaveTextContent('have not answered');
  for (const label of ['Hosts OK', 'Power state']) {
    expect(tile(label)).not.toHaveTextContent('Could not refresh');
  }
});

describe('the recent actions of a pack that gives no summary', () => {
  it.each([
    ['refuses the account', forbidden, 'Your account cannot read Operation.'],
    ['is down', down, 'The tool does not answer'],
  ])('say why when it %s', async (_, answer, reason) => {
    // With no job of Slurm either, the table is empty.
    const none = () => json({ jobs: [] });
    await openLive('/', { [SUMMARIES.operation]: answer, [SLURM_JOBS]: none });
    await pass(40 * SECOND);
    expect(main()).toHaveTextContent(`No data yet from Operation${reason}`);
  });
});

describe.each(BOTH)('a Supervision silent since the page opened, as %s', (role) => {
  const silent = { [SUMMARIES.supervision]: down };

  it('counts no host OK, and watches only those another pack puts aside', async () => {
    await openLive('/', silent, role);
    expect(tile('Hosts OK')).toHaveTextContent('No data yetNo answer yet from Supervision.');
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
        expect(sourceTile('Supervision')).toHaveTextContent(/^SupervisionNo answerNo data yet/);
        expect(tile('Hosts OK')).toHaveTextContent('No data yetThe tool does not answer');
      }
      answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
      await pass(31 * SECOND);
      expect(screen.queryByText(/has not answered/)).toBeNull();
      expect(tile('Hosts OK')).toHaveTextContent('3 / 6');
      expect(seeAll()).toHaveAttribute('href', '/hosts?state=error,unknown,maintenance');
      if (role === 'viewer') return;
      palette('c018');
      expect(screen.getAllByRole('option')[0]).toHaveTextContent('r01, ok');
    },
    OUTAGE_TIMEOUT
  );

  it('or that refuses the account, is said to refuse it', async () => {
    await openLive('/', { [SUMMARIES.supervision]: forbidden }, role);
    expect(tile('Hosts OK')).toHaveTextContent('No data yetYour account cannot read Supervision.');
    expect(watched(role, 'c330')).toBeInTheDocument();
    expect(watched(role, 'c018')).toBeNull();
  });
});

describe.each(BOTH)('a site with no pack at all, as %s', (role) => {
  it('has no count of the hosts OK, and awaits no pack', async () => {
    await openLive('/', { ...SUPERVISION_ONLY, [SUMMARIES.supervision]: absent }, role);
    expect(screen.queryByText('Hosts OK')).toBeNull();
    // Firing alerts, CPU, GPU and Cluster power, with no hole before them.
    expect(tileCells()).toHaveLength(4);
    expect(screen.queryByText('Watch list')).toBeNull();
    expect(document.body).not.toHaveTextContent(
      /(No data yet|No answer yet) from (Supervision|Operation|Slurm)|HTTP 404/
    );
    expect(layers()).toEqual(['Federated', 'Alerts']);
  });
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
      for (const wait of [62, 90]) {
        await pass(wait * SECOND);
        expect(host('c018')).toHaveAccessibleName('c018, OK');
        expect(host('c017')).toHaveAccessibleName('c017, Error');
        expect(tile('Hosts OK')).toHaveTextContent('3 / 6');
        expect(map()).toHaveTextContent('Not on the map: Slurm (unavailable).');
      }
      layer('slurm');
      expect(host('c018')).toHaveAccessibleName('c018, Unknown or old data');
      expect(map()).not.toHaveTextContent('Not on the map');
      layer('fed');
      answers[SUMMARIES.slurm] = () => json(summaryNow('slurm', drained));
      await pass(31 * SECOND);
      expect(host('c018')).toHaveAccessibleName('c018, Maintenance');
      expect(map()).not.toHaveTextContent('Not on the map');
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
      expect(sourceTile(name)).toHaveTextContent(`${name}Not installed on this site`);
    }
    expect(layers()).toEqual(['Federated', 'Slurm', 'Alerts']);
    // c018, c330 and g042 take jobs; mg1 is not a Slurm node, so nothing says how it is.
    expect(tile('Hosts OK')).toHaveTextContent('3 / 6');
    expect(seeAll()).toHaveAccessibleName('See all 3');
    expect(screen.queryByText('Power state')).toBeNull();
    if (role === 'viewer') return expect(recent()).toBeNull();
    expect(main()).toHaveTextContent('Jobs of the Slurm pack, with who asked for them');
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
    expect(tile('Hosts OK')).toHaveTextContent('6 / 6');
    expect(screen.queryByText('Watch list')).toBeNull();
  });
});

describe('the tiles of Operations', () => {
  const ISSUES = 'Issues, nobody on it';
  const card = (label: string) => screen.getByText(label).closest('a')!;
  const ofHosts = (asked: string[]) =>
    asked.filter((path) => path.startsWith(`${SUPERVISION_HOSTS}/`));

  it.each(['operator', 'viewer'] as const)(
    'count the open issues and the maintenances, as %s',
    async (role) => {
      await openLive('/', {}, role);
      expect(card(ISSUES)).toHaveTextContent(
        /^Issues, nobody on it3of 3 issues, oldest 3 h 55 \(c018\)$/
      );
      expect(card(ISSUES)).toHaveAttribute('href', '/operations?stage=detected');
      // The details are not read here: no start to give.
      expect(card('In maintenance')).toHaveTextContent(/^In maintenance1 node$/);
      expect(card('In maintenance')).toHaveAttribute('href', '/operations?stage=maintenance');
      expect([...card(ISSUES).closest('[style*="--kpi-grid-cols-"]')!.children]).toHaveLength(2);
      expect(screen.getByRole('region', { name: 'In the last 24 hours' })).toBeVisible();
      // They come with the actions and the plans.
      expect(main()).not.toHaveTextContent(/Back in production|Planned|nothing planned/i);
      expect(document.body).not.toHaveTextContent(/Demo(?!Host)/);
    }
  );

  it.each([
    [ISSUES, '?stage=detected'],
    ['In maintenance', '?stage=maintenance'],
  ])('lead to Operations from %s, which the keyboard reaches', async (label, search) => {
    const { router } = await openLive('/');
    const tile = card(label);
    act(() => tile.focus());
    expect(tile).toHaveFocus();
    expect(tile.tabIndex).toBe(0);
    // What Enter does on a link that has the focus.
    fireEvent.click(tile);
    expect(router.state.location).toMatchObject({ pathname: '/operations', search });
  });

  it('count the nodes in maintenance, whatever Now has read of them', async () => {
    const by = { c212: 'jdoe', c401: 'jdoe', c402: 'alice' };
    const { router } = await openLive('/', maintenances(by));
    expect(card('In maintenance')).toHaveTextContent(/^In maintenance3 nodes$/);
    await act(() => router.navigate('/operations'));
    await pass(5 * SECOND);
    await act(() => router.navigate('/'));
    await pass(SECOND);
    expect(card('In maintenance')).toHaveTextContent(
      /^In maintenance3 nodesoldest since .+ \(c\[212,401\]\)$/
    );
  });

  it('count them while the worker of Supervision is stuck, and say that its data is old', async () => {
    const site = maintenances({ c212: 'jdoe', c401: 'jdoe', c402: 'alice' });
    const stuck = oldPass(site[SUMMARIES.supervision]);
    await openLive('/', { ...site, [SUMMARIES.supervision]: stuck });
    expect(card('In maintenance')).toHaveTextContent(
      /^In maintenance3 nodesSupervision data is stale$/
    );
  });

  it('give the oldest maintenance once Now has read them all', async () => {
    const detail = { [routesOf('c212').detail]: () => json(hostDetail('c212', 'jdoe')) };
    const { router } = await openLive('/operations', detail);
    await act(() => router.navigate('/'));
    await pass(SECOND);
    expect(card('In maintenance')).toHaveTextContent(
      /^In maintenance1 nodeoldest since .+ \(c212\)$/
    );
  });

  it.each([
    ['Alertmanager', { [ALERTS]: hang }, false],
    ['Supervision', { [SUMMARIES.supervision]: hang }, true],
    ['the host list', { [HOSTS]: hang }, true],
  ])('give no zero while %s is still to answer', async (source, waiting, both) => {
    const idle = { state: 'ok', text: 'idle' } as const;
    const ok = { state: 'ok', text: 'ok' } as const;
    await openLive('/', {
      [ALERTS]: () => json([]),
      [SUMMARIES.supervision]: () =>
        json(summaryNow('supervision', { c017: ok, c212: ok, c330: ok })),
      [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle, c212: idle })),
      ...waiting,
    });
    const none = `No data yetNo answer yet from ${source}.`;
    expect(card(ISSUES)).toHaveTextContent(`${ISSUES}${none}`);
    expect(card('In maintenance')).toHaveTextContent(
      both ? `In maintenance${none}` : 'In maintenance0 nodes'
    );
  });

  describe('once a source goes quiet', () => {
    const idle = { state: 'ok', text: 'idle' } as const;
    const ok = { state: 'ok', text: 'ok' } as const;
    const quiet: Record<string, Answer> = {
      [ALERTS]: () => json([]),
      [SUMMARIES.supervision]: () =>
        json(summaryNow('supervision', { c017: ok, c212: ok, c330: ok })),
      // c212 stays drained.
      [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle })),
    };
    const noDrain = {
      [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle, c212: idle })),
    };

    it.each([
      ['Slurm', {}, { [SUMMARIES.slurm]: down }, false],
      [
        'Supervision',
        noDrain,
        { [SUMMARIES.supervision]: oldPass(quiet[SUMMARIES.supervision]) },
        true,
      ],
      ['Alertmanager', noDrain, ALERTMANAGER_DOWN, false],
    ])(
      'give no zero for %s',
      async (source, first, then, both) => {
        const { answers } = await openLive('/', { ...quiet, ...first });
        Object.assign(answers, then);
        await pass(130 * SECOND);
        const stale = `Stale${source} data is stale`;
        expect(card(ISSUES)).toHaveTextContent(`${ISSUES}${stale}`);
        expect(card('In maintenance')).toHaveTextContent(
          both ? `In maintenance${stale}` : 'In maintenance0 nodes'
        );
      },
      OUTAGE_TIMEOUT
    );

    it(
      'keep their zero on the return to a hidden tab, until it has been silent twice',
      async () => {
        const { answers, hide } = await openLive('/', { ...quiet, ...noDrain });
        act(() => hide(true));
        // In short steps: act takes the many frames of a chart's animation for a loop of updates.
        for (let i = 0; i < 30; i++) await pass(10 * SECOND);
        Object.assign(answers, PACKS_DOWN);
        act(() => hide(false));
        const said = [];
        for (let s = 0; s <= 45; s++) {
          said.push(card(ISSUES).textContent);
          await pass(SECOND);
        }
        const last = said.lastIndexOf(`${ISSUES}0no issue`);
        expect(said.slice(0, last + 1).every((text) => text === `${ISSUES}0no issue`)).toBe(true);
        expect(last).toBeGreaterThan(25);
        expect(last).toBeLessThanOrEqual(35);
        expect(said.at(-1)).toBe(`${ISSUES}StaleSlurm data is stale`);
      },
      OUTAGE_TIMEOUT
    );

    it(
      'keep the power states on the return to a hidden tab, until Operation is asked',
      async () => {
        const { answers, hide } = await openLive('/', quiet);
        expect(tile('Power state')).toHaveTextContent('4 on1 off, 1 BMC not answering');
        act(() => hide(true));
        for (let i = 0; i < 30; i++) await pass(10 * SECOND);
        answers[SUMMARIES.operation] = hang;
        act(() => hide(false));
        await pass(200);
        expect(tile('Power state')).toHaveTextContent('4 on1 off, 1 BMC not answering');
        await pass(40 * SECOND);
        expect(tile('Power state')).toHaveTextContent('StaleOperation data is stale');
      },
      OUTAGE_TIMEOUT
    );

    it(
      'say that the count is without it',
      async () => {
        const { answers } = await openLive('/');
        expect(card(ISSUES)).not.toHaveTextContent('stale');
        answers[SUMMARIES.slurm] = down;
        await pass(130 * SECOND);
        expect(card(ISSUES)).toHaveTextContent(
          /^Issues, nobody on it3of 3 issues, oldest .+ \(c018\)Slurm data is stale$/
        );
        expect(card('In maintenance')).toHaveTextContent(/^In maintenance1 node$/);
      },
      OUTAGE_TIMEOUT
    );

    it('say it too of one that never answered', async () => {
      await openLive('/', { [SUMMARIES.slurm]: hang });
      expect(card(ISSUES)).toHaveTextContent(
        /^Issues, nobody on it3of 3 issues, oldest .+ \(c018\)No answer yet from Slurm\.$/
      );
    });
  });

  it("do not say that nobody is on an issue before BBUI's store has answered", OUTAGE, async () => {
    const { answers } = await openLive('/', { [BOARD]: hang });
    expect(card(ISSUES)).toHaveTextContent(
      /^Issues, nobody on itNo data yet3 issues, oldest 3 h 55 \(c018\)/
    );
    // Nor what is new since the last visit, which is not known.
    expect(screen.queryByRole('region', { name: /visit|24 hours/ })).toBeNull();
    delete answers[BOARD];
    await pass(60 * SECOND);
    expect(card(ISSUES)).toHaveTextContent(/^Issues, nobody on it3of 3 issues/);
  });

  it('say that there is no issue once all have answered', async () => {
    const idle = { state: 'ok', text: 'idle' } as const;
    const ok = { state: 'ok', text: 'ok' } as const;
    await openLive('/', {
      [ALERTS]: () => json([]),
      [SUMMARIES.supervision]: () =>
        json(summaryNow('supervision', { c017: ok, c212: ok, c330: ok })),
      [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: idle, c212: idle })),
    });
    expect(card(ISSUES)).toHaveTextContent(/^Issues, nobody on it0no issue$/);
  });

  it(
    'ask for no host, whatever is in maintenance',
    async () => {
      const names = Array.from({ length: 100 }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);
      const crowd = maintenances(Object.fromEntries(names.map((n) => [n, 'alice'])));
      const { asked } = await openLive('/', crowd);
      expect(card('In maintenance')).toHaveTextContent(/^In maintenance101 nodes$/);
      await pass(3 * 60 * SECOND);
      expect(asked.filter((path) => path === SUMMARIES.supervision).length).toBeGreaterThan(5);
      expect(ofHosts(asked)).toEqual([]);
    },
    OUTAGE_TIMEOUT
  );
});
