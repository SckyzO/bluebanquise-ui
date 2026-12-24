import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import error422 from '../live/fixtures/error-422.json';
import {
  ALERTS,
  down,
  firing,
  hang,
  HOSTS,
  json,
  OPERATION_JOBS,
  PENDING,
  QUERY,
  RANGE,
  refuse,
  SILENCES,
  SLURM_JOBS,
  type Answer,
} from '../live/fixtures/site';
import {
  ALERTMANAGER_DOWN,
  ALL_DOWN,
  flat,
  forbidden,
  notFound,
  openLive,
  pass,
  PROMETHEUS_DOWN,
  SECOND,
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
const TILES = ['Firing alerts', 'CPU allocated', 'GPU allocated', 'Cluster power'];
/** The tile of a label: as far up as it holds no other. */
function tile(label: string): HTMLElement {
  let node = screen
    .getAllByText(label)
    .find((el) => el.closest('h2') === null && el.closest('a') === null)!;
  const alone = (el: HTMLElement) =>
    TILES.every((other) => other === label || !el.textContent.includes(other)) &&
    !el.textContent.includes('Hosts OK');
  while (alone(node.parentElement!)) node = node.parentElement!;
  return node;
}
/** What only an answer can say. */
const NONE = /(?<!\.)\b0 |No alert is firing|No event yet|BMC not answering|need a look/;

/** The shell around the page too, for its sidebar. */
const expectNoNone = () => expect(document.body).not.toHaveTextContent(NONE);

describe('the overview of a live site', () => {
  it('draws what Prometheus and Alertmanager give, and says what is not connected yet', async () => {
    await openLive('/');
    expect(screen.getByText(/^Cluster, 6 hosts\. BlueBanquise packs, /)).toBeVisible();
    expect(tile('Firing alerts')).toHaveTextContent(/2 pending, 1 silenced/);
    expect(tile('CPU allocated')).toHaveTextContent(/50\.0 %of the Slurm CPUs/);
    expect(tile('GPU allocated')).toHaveTextContent(/50\.0 %of the Slurm GPUs/);
    expect(within(main()).getByRole('list', { name: 'Firing alerts' })).toHaveTextContent('c212');
    for (const [title, part] of [
      ['Hosts OK', 'the Supervision pack'],
      ['Operations', 'the Supervision pack'],
      ['Cluster map', 'the Supervision pack'],
      ['Activity', 'Loki'],
      ['Recent actions', 'the Operation pack'],
    ] as const) {
      expect(screen.getByRole('region', { name: title })).toHaveTextContent(
        `Not connected yetThis card needs ${part}. It comes with a next version.`
      );
    }
    expectNoNone();
  });

  it('gives the power of the cluster while the Operation pack is not read', async () => {
    await openLive('/');
    expect(tile('Cluster power')).toHaveTextContent(/532\.0 kWsum of the BMC readings/);
    expect(screen.queryByText('Power state')).toBeNull();
  });

  it('hides from a viewer what it hides in the demo', async () => {
    await openLive('/', {}, 'viewer');
    expect(screen.getByRole('region', { name: 'Hosts OK' })).toBeVisible();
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
    await openLive('/', PROMETHEUS_DOWN);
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
      await openLive('/', { [RANGE]: stopped((seconds) => seconds <= 30) });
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
      await openLive('/', { [RANGE]: stopped(() => true) });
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
    ])('by %s, keeps the values and says so in the banner alone', async (_, url) => {
      const { answers } = await openLive('/');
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
        for (const label of ['CPU allocated', 'GPU allocated', 'Cluster power']) {
          expect(tile(label)).toHaveTextContent('—');
          expect(tile(label)).not.toHaveTextContent(/\d/);
        }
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
      await openLive('/', { [RANGE]: rejecting(rejects) });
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
  it('has no watch list while no pack says how the hosts are', async () => {
    await openLive('/');
    expect(screen.queryByText('Watch list')).toBeNull();
    expect(screen.queryByText('See all 6')).toBeNull();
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

  it('finds a host in the palette by the inventory, with no state', async () => {
    await openLive('/');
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
