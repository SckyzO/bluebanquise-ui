import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import hosts from '../live/fixtures/hosts.json';
import {
  absent,
  ALERTS,
  amAlert,
  down,
  firing,
  hang,
  HOSTS,
  json,
  PENDING,
  SILENCES,
  SLURM_HOSTS,
  SUMMARIES,
  summaryNow,
} from '../live/fixtures/site';
import {
  ALERTMANAGER_DOWN,
  forbidden,
  notFound,
  openLive,
  OUTAGE,
  pass,
  PROMETHEUS_DOWN,
  SECOND,
  webPage,
} from './fixtures/livePage';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const card = (name: string) => within(screen.getByRole('region', { name }));
const main = () => screen.getByRole('main');
const state = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
/** What only an answer can say. */
const NONE = /\b0 |No alert matches|No active silence/;

describe('the alerts page of a live site', () => {
  it('lists what Alertmanager holds, with no button to silence and no routing', async () => {
    await openLive('/alerts');
    expect(card('Alerts').getByText(/^6 alerts in \d groups, grouped by alertname$/)).toBeVisible();
    expect(card('Alerts').getByText('DemoHostDown')).toBeVisible();
    expect(card('Silences').getByText('host="c017"')).toBeVisible();
    expect(screen.queryByRole('button', { name: /silence/i })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Routing' })).toBeNull();
  });

  it('says that it has no data yet while nothing has answered, and never none', async () => {
    await openLive('/alerts', { [HOSTS]: hang, [ALERTS]: hang, [SILENCES]: hang, [PENDING]: hang });
    for (const name of ['Alerts', 'Silences']) {
      expect(card(name).getByText('No data yet')).toBeVisible();
      expect(card(name).getByText('No answer yet from Alertmanager.')).toBeVisible();
    }
    expect(main()).not.toHaveTextContent(NONE);
    state('Pending');
    expect(card('Alerts').getByText('No answer yet from Prometheus.')).toBeVisible();
    expect(main()).not.toHaveTextContent(NONE);
  });

  it('says so while Alertmanager is down, and still gives the pending ones of Prometheus', async () => {
    await openLive('/alerts', ALERTMANAGER_DOWN);
    await pass(30 * SECOND);
    expect(card('Alerts').getByText('No data yet')).toBeVisible();
    expect(main()).not.toHaveTextContent(NONE);
    state('Pending');
    expect(card('Alerts').getByText('IpmiExporterDown')).toBeVisible();
    expect(card('Alerts').getByText('2 pending on c330')).toBeVisible();
    expect(main()).not.toHaveTextContent(NONE);
  });

  it('says that the account cannot read Alertmanager when it is refused', async () => {
    await openLive('/alerts', { [ALERTS]: forbidden, [SILENCES]: forbidden });
    for (const name of ['Alerts', 'Silences']) {
      expect(card(name).getByText('Your account cannot read Alertmanager.')).toBeVisible();
    }
  });

  it.each([
    ['a 404', notFound, 'Alertmanager answered HTTP 404.'],
    ['a web page', webPage, 'Alertmanager answered something BBUI cannot read.'],
  ])('says what Alertmanager answered when that is %s', async (_, answer, sentence) => {
    await openLive('/alerts?alert=x', { [ALERTS]: answer, [SILENCES]: answer });
    for (const name of ['Alerts', 'Silences']) {
      expect(card(name).getByText('No data yet')).toBeVisible();
      expect(card(name).getByText(sentence)).toBeVisible();
    }
    expect(within(screen.getByRole('dialog')).getByText(sentence)).toBeVisible();
    expect(screen.queryByText(/No answer yet from Alertmanager/)).toBeNull();
  });

  it('keeps what it has when Alertmanager gives one unreadable answer', async () => {
    const { answers } = await openLive('/alerts');
    const before = main().textContent;
    const good = answers[ALERTS]!;
    let bad = 0;
    answers[ALERTS] = (query, signal) => {
      bad += 1;
      answers[ALERTS] = good;
      return webPage(query, signal);
    };
    await pass(11 * SECOND);
    expect(bad).toBe(1);
    expect(main().textContent).toBe(before);
  });

  it.each([
    ['answers 404', notFound, 'Alertmanager answered HTTP 404.'],
    ['refuses the account', forbidden, 'Your account cannot read Alertmanager.'],
  ])('says that its lists are old once Alertmanager %s', async (_, answer, sentence) => {
    const { answers } = await openLive('/alerts');
    const SAID = `Could not refresh: ${sentence}`;
    expect(main()).not.toHaveTextContent(/Could not refresh/);
    Object.assign(answers, { [ALERTS]: answer });
    await pass(11 * SECOND);
    expect(card('Alerts').getByText(SAID)).toBeVisible();
    expect(card('Alerts').getByText('DemoHostDown')).toBeVisible();
    expect(card('Silences').queryByText(SAID)).toBeNull();
    // Prometheus gives the pending ones.
    state('Pending');
    expect(card('Alerts').queryByText(SAID)).toBeNull();
    state('All');
    Object.assign(answers, { [SILENCES]: answer });
    await pass(11 * SECOND);
    expect(card('Silences').getByText(SAID)).toBeVisible();
    expect(card('Silences').getByText('host="c017"')).toBeVisible();
    expect(screen.queryByText(/has not answered/)).toBeNull();
  });

  it.each([
    ['answers 404', notFound, 'Prometheus answered HTTP 404.'],
    ['refuses the account', forbidden, 'Your account cannot read Prometheus.'],
  ])('says that the pending ones are old once Prometheus %s', async (_, answer, sentence) => {
    const { answers } = await openLive('/alerts');
    const SAID = `Could not refresh: ${sentence}`;
    answers[PENDING] = answer;
    await pass(16 * SECOND);
    // Under All too, while Alertmanager answers.
    expect(card('Alerts').getByText(SAID)).toBeVisible();
    state('Pending');
    expect(card('Alerts').getByText(SAID)).toBeVisible();
    expect(card('Alerts').getByText('IpmiExporterDown')).toBeVisible();
    state('Firing');
    expect(card('Alerts').queryByText(SAID)).toBeNull();
    // Both refuse: the one that gives most of the list is named under All.
    answers[ALERTS] = forbidden;
    await pass(11 * SECOND);
    state('All');
    expect(
      card('Alerts').getByText('Could not refresh: Your account cannot read Alertmanager.')
    ).toBeVisible();
    expect(card('Alerts').queryByText(SAID)).toBeNull();
    state('Pending');
    expect(card('Alerts').getByText(SAID)).toBeVisible();
  });

  it('has its alerts while the silences have not answered', async () => {
    await openLive('/alerts', { [SILENCES]: down });
    expect(card('Alerts').getByText('DemoHostDown')).toBeVisible();
    expect(card('Silences').getByText('No data yet')).toBeVisible();
    expect(screen.queryByText('No active silence')).toBeNull();
  });

  it('says none once the answers are in, with no word of a button that is not there', async () => {
    await openLive('/alerts', {
      [ALERTS]: () => json([]),
      [SILENCES]: () => json([]),
      [PENDING]: () => json(firing()),
    });
    expect(card('Alerts').getByText('No alert matches')).toBeVisible();
    expect(card('Silences').getByText('No active silence')).toBeVisible();
    expect(
      card('Silences').getByText('A silence set in Alertmanager shows here until it ends.')
    ).toBeVisible();
  });

  it('does not say that nothing is pending before Prometheus has answered', async () => {
    await openLive('/alerts', { [ALERTS]: () => json([]), [PENDING]: down });
    expect(card('Alerts').getByText('No answer yet from Prometheus.')).toBeVisible();
    state('Firing');
    expect(card('Alerts').getByText('No alert matches')).toBeVisible();
  });

  it('says that the pending ones are not known while Prometheus is silent', async () => {
    const { answers } = await openLive('/alerts', { [PENDING]: down });
    expect(
      card('Alerts').getByText(
        /^\d alerts in \d groups, grouped by alertname\. The pending ones are not known\.$/
      )
    ).toBeVisible();
    state('Firing');
    expect(card('Alerts').getByText(/^3 alerts in 3 groups, grouped by alertname$/)).toBeVisible();
    state('All');
    answers[PENDING] = () => json(firing());
    await pass(31 * SECOND);
    expect(main()).not.toHaveTextContent('not known');
  });

  it('does not say that a group has no alert before the host list has answered', async () => {
    const { answers } = await openLive('/alerts?group=fn_compute', { [HOSTS]: down });
    expect(card('Alerts').getByText('No answer yet from the host list.')).toBeVisible();
    answers[HOSTS] = () => json({ hosts: [{ host: 'c212', group: 'fn_compute', groups: [] }] });
    await pass(31 * SECOND);
    expect(card('Alerts').getByText('DemoHostDown')).toBeVisible();
  });
});

describe('the search of the alerts', () => {
  it('finds an alert with no host by the value of a label', async () => {
    const port = amAlert('SwitchPortDown', { instance: 'sw1:9116', team: 'network' });
    const node = amAlert('NodeDown', { host: 'c017', job: 'sw1-room' });
    await openLive('/alerts', { [ALERTS]: () => json([port, node]) });
    const search = (value: string) =>
      fireEvent.change(screen.getByLabelText('Filter alerts'), { target: { value } });
    search('SW1');
    expect(card('Alerts').getByText('SwitchPortDown')).toBeVisible();
    expect(card('Alerts').queryByText('NodeDown')).toBeNull();
    search('nodedown c017');
    expect(card('Alerts').getByText('NodeDown')).toBeVisible();
    search('team');
    expect(card('Alerts').getByText('No alert matches')).toBeVisible();
  });
});

describe('the alerts that have not reached Alertmanager', () => {
  const lost = () => screen.queryByText(/reached Alertmanager/);
  const open = async (...list: Parameters<typeof firing>) => {
    await openLive('/alerts', {
      [ALERTS]: () => json([]),
      [PENDING]: () => json(firing(...list)),
    });
    expect(lost()).toBeNull();
    await pass(125 * SECOND);
  };

  it('are not claimed while Alertmanager refuses the account', OUTAGE, async () => {
    await openLive('/alerts', {
      [ALERTS]: forbidden,
      [PENDING]: () => json(firing(['NodeDown', { host: 'c017' }])),
    });
    await pass(125 * SECOND);
    expect(card('Alerts').getByText('Your account cannot read Alertmanager.')).toBeVisible();
    expect(lost()).toBeNull();
  });

  it('are named above the list, by name and host', OUTAGE, async () => {
    await open(
      ['NodeHighLoad', { host: 'c330' }],
      ['NodeMemoryPressure', { host: 'c017' }],
      ['NodeMemoryPressure', { host: 'c212' }]
    );
    expect(lost()).toHaveTextContent(
      /^3 alerts fire in Prometheus and have not reached Alertmanager: NodeHighLoad on c330, NodeMemoryPressure on c017 and c212$/
    );
    const list = screen.getByRole('region', { name: 'Alerts' });
    expect(lost()!.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('is one, in the singular', OUTAGE, async () => {
    await open(['NodeDown', { host: 'c017' }]);
    expect(lost()).toHaveTextContent(
      /^1 alert fires in Prometheus and has not reached Alertmanager: NodeDown on c017$/
    );
  });

  it('folds the names of more than three hosts', OUTAGE, async () => {
    await open(
      ...['c017', 'c018', 'c212', 'c330'].map((host): [string, { host: string }] => [
        'NodeDown',
        { host },
      ])
    );
    expect(lost()).toHaveTextContent(/: NodeDown on c\[017-018,212,330\]$/);
  });

  it('gives a name once, with how many, for machines outside the inventory', OUTAGE, async () => {
    const error = vi.spyOn(console, 'error');
    await open(
      ['TargetDown', { instance: 'sw1:9116' }],
      ['TargetDown', { instance: 'sw2:9116' }],
      ['TargetDown', { host: 'c017' }],
      ['DiskFull', { instance: 'sw1:9116' }]
    );
    expect(lost()).toHaveTextContent(
      /^4 alerts fire .*: TargetDown \(2\), TargetDown on c017, DiskFull$/
    );
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('the drawer of an alert on a live site', () => {
  const SWITCH = amAlert('SwitchPortDown', { instance: 'sw1:9116', port: '12', team: 'network' });
  const drawer = () => within(screen.getByRole('dialog'));
  const url = `/alerts?alert=${encodeURIComponent(SWITCH.fingerprint)}`;
  const labels = () =>
    drawer()
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);

  it('shows the label rack as Alertmanager has it', async () => {
    const racked = amAlert('NodeDown', { host: 'c017', rack: 'rack_r01' });
    const open = `/alerts?alert=${encodeURIComponent(racked.fingerprint)}`;
    await openLive(open, { [ALERTS]: () => json([racked]) });
    expect(labels()).toContainEqual(['rack', 'rack_r01']);
  });

  it('shows every label of one with no host, and nothing that needs a host', async () => {
    await openLive(url, { [ALERTS]: () => json([SWITCH]) });
    expect(labels()).toEqual([
      ['alertname', 'SwitchPortDown'],
      ['severity', 'critical'],
      ['instance', 'sw1:9116'],
      ['port', '12'],
      ['team', 'network'],
    ]);
    expect(drawer().getByRole('heading', { name: 'SwitchPortDown' })).toBeVisible();
    expect(screen.queryByText(/all hosts/)).toBeNull();
    expect(drawer().queryByRole('link', { name: /sw1/ })).toBeNull();
    expect(drawer().queryByRole('button', { name: /silence/i })).toBeNull();
  });

  it('gives the severity of the alert as Alertmanager holds it', async () => {
    const paged = amAlert('SwitchPortDown', { instance: 'sw1:9116', severity: 'page' });
    await openLive(`/alerts?alert=${encodeURIComponent(paged.fingerprint)}`, {
      [ALERTS]: () => json([paged]),
    });
    expect(labels()).toContainEqual(['severity', 'page']);
  });

  it('gives no link to a machine and shows every label before the host list has answered', async () => {
    const { answers } = await openLive(url, { [HOSTS]: down, [ALERTS]: () => json([SWITCH]) });
    expect(labels()).toEqual([
      ['alertname', 'SwitchPortDown'],
      ['severity', 'critical'],
      ['instance', 'sw1:9116'],
      ['port', '12'],
      ['team', 'network'],
    ]);
    expect(screen.queryByRole('link', { name: 'sw1', hidden: true })).toBeNull();
    const row = document.querySelector('li[data-row]');
    expect(row).toHaveTextContent(/^sw1/);
    answers[HOSTS] = () => json({ hosts: [{ host: 'sw1', group: 'fn_switch', groups: [] }] });
    await pass(31 * SECOND);
    expect(drawer().getByRole('link', { name: 'sw1' })).toHaveAttribute('href', '/hosts/sw1');
    expect(screen.getAllByRole('link', { name: 'sw1', hidden: true })).toHaveLength(2);
    expect(labels()).not.toContainEqual(['port', '12']);
  });

  it('shows the host it names, when that host is not in the inventory', async () => {
    const lost = amAlert('NodeDown', { host: 'sw9' });
    await openLive(`/alerts?alert=${encodeURIComponent(lost.fingerprint)}`, {
      [ALERTS]: () => json([lost]),
    });
    expect(labels()).toContainEqual(['host', 'sw9']);
    expect(drawer().queryByRole('link', { name: 'sw9' })).toBeNull();
  });

  it('keeps the labels of one with a host to those that say where it is', async () => {
    const node = amAlert('NodeDown', { host: 'c017', job: 'node' });
    await openLive(`/alerts?alert=${encodeURIComponent(node.fingerprint)}`, {
      [ALERTS]: () => json([node]),
    });
    expect(labels()).not.toContainEqual(['job', 'node']);
    expect(drawer().getByRole('link', { name: 'c017' })).toHaveAttribute('href', '/hosts/c017');
  });

  it('does not say that an alert is over before the answers are in', async () => {
    const { answers } = await openLive(url, { ...ALERTMANAGER_DOWN, ...PROMETHEUS_DOWN });
    expect(drawer().getByText('No answer yet from Alertmanager.')).toBeVisible();
    expect(screen.queryByText('This alert is no longer active')).toBeNull();
    answers[ALERTS] = () => json([SWITCH]);
    await pass(11 * SECOND);
    expect(drawer().getByText('sw1:9116')).toBeVisible();
    answers[ALERTS] = () => json([]);
    await pass(11 * SECOND);
    expect(drawer().getByText('This alert is no longer active')).toBeVisible();
  });

  it('follows a pending alert that fires, though Alertmanager says so before Prometheus', async () => {
    const LABELS = { host: 'c017', instance: 'c017:9100' };
    const answer = firing(['NodeDown', LABELS]);
    const [alert] = answer.data.alerts;
    const pending = { ...answer, data: { alerts: [{ ...alert!, state: 'pending' as const }] } };
    const { answers } = await openLive('/alerts', {
      [ALERTS]: () => json([]),
      [PENDING]: () => json(pending),
    });
    fireEvent.click(screen.getByRole('button', { name: /^NodeDown on c017:/ }));
    expect(drawer().getByText('Pending')).toBeVisible();
    // Prometheus is read again 5 s after Alertmanager.
    answers[ALERTS] = () => json([amAlert('NodeDown', { ...LABELS, prometheus: 'mg1' })]);
    answers[PENDING] = () => json(answer);
    await pass(11 * SECOND);
    expect(drawer().getByText('Firing')).toBeVisible();
    await pass(6 * SECOND);
    expect(drawer().getByText('Firing')).toBeVisible();
  });

  it('shows the alert of its address, and not the one it showed before', async () => {
    const other = amAlert('NodeDown', { host: 'c017' });
    const { router } = await openLive(url, { [ALERTS]: () => json([SWITCH, other]) });
    expect(drawer().getByRole('heading', { name: 'SwitchPortDown' })).toBeVisible();
    // As a click on the notification of an alert that has resolved since.
    await act(() => router.navigate('/alerts?alert=gone'));
    expect(drawer().getByText('This alert is no longer active')).toBeVisible();
    expect(router.state.location.search).toBe('?alert=gone');
  });

  it('says that a pending alert fires when it does not reach Alertmanager', OUTAGE, async () => {
    const answer = firing(['NodeDown', { host: 'c017', instance: 'c017:9100' }]);
    const [alert] = answer.data.alerts;
    const pending = { ...answer, data: { alerts: [{ ...alert!, state: 'pending' as const }] } };
    const { answers } = await openLive('/alerts', {
      [ALERTS]: () => json([]),
      [PENDING]: () => json(pending),
    });
    fireEvent.click(screen.getByRole('button', { name: /^NodeDown on c017:/ }));
    answers[PENDING] = () => json(answer);
    await pass(150 * SECOND);
    expect(
      drawer().getByText('This alert fires in Prometheus and has not reached Alertmanager')
    ).toBeVisible();
    expect(screen.queryByText('This alert is no longer active')).toBeNull();
    expect(drawer().getAllByRole('button', { name: 'Close' }).at(-1)).toHaveFocus();
    answers[PENDING] = () => json(firing());
    await pass(16 * SECOND);
    expect(drawer().getByText('This alert is no longer active')).toBeVisible();
  });
});

describe('a filter that needs a pack, on the alerts of a live site', () => {
  const notKnown = (facts: string) =>
    `The ${facts} of the hosts are not known here: this filter matches nothing.`;
  const PARTITIONS = notKnown('partitions');

  it('matches once Slurm has said its partitions', async () => {
    await openLive('/alerts?partition=cpu');
    expect(card('Alerts').getByText(/^\d alerts? in \d groups?,/)).toBeVisible();
    expect(main()).not.toHaveTextContent('No alert matches');
    expect(main()).not.toHaveTextContent(PARTITIONS);
  });

  it.each([
    ['is silent', down, 'No answer yet from the Slurm pack.'],
    ['refuses the account', forbidden, 'Your account cannot read the Slurm pack.'],
  ])('waits for the Slurm pack while its list %s', async (_, answer, sentence) => {
    await openLive('/alerts?partition=cpu', { [SLURM_HOSTS]: answer });
    expect(card('Alerts').getByText('No data yet')).toBeVisible();
    expect(card('Alerts').getByText(sentence)).toBeVisible();
    expect(main()).not.toHaveTextContent('No alert matches');
  });

  // A pack that has just started: its summary names no host yet.
  const started = () => json({ ...summaryNow('slurm'), hosts: {} });

  it('matches by the list of a pack whose summary names no host yet', async () => {
    await openLive('/alerts?partition=cpu', { [SUMMARIES.slurm]: started });
    expect(card('Alerts').getByText(/^\d alerts? in \d groups?,/)).toBeVisible();
  });

  it('says that the list is refused while the summary names no host', async () => {
    await openLive('/alerts?partition=cpu', {
      [SUMMARIES.slurm]: started,
      [SLURM_HOSTS]: forbidden,
    });
    expect(card('Alerts').getByText('Your account cannot read the Slurm pack.')).toBeVisible();
  });

  it.each([
    ['is down', down, 'The tool does not answer'],
    ['refuses the account', forbidden, 'Your account cannot read the Slurm pack.'],
  ])('waits for the Slurm pack while its summary %s', async (_, answer, sentence) => {
    await openLive('/alerts?partition=cpu', { [SUMMARIES.slurm]: answer });
    await pass(40 * SECOND);
    expect(card('Alerts').getByText('No data yet')).toBeVisible();
    expect(card('Alerts').getByText(sentence)).toBeVisible();
  });

  it.each([
    ['for a viewer', 'viewer', {}],
    ['on a site without Slurm', 'operator', { [SUMMARIES.slurm]: absent }],
  ] as const)('says that the partitions are not known %s', async (_, role, answers) => {
    await openLive('/alerts?partition=cpu', answers, role);
    expect(card('Alerts').getByText(PARTITIONS)).toBeVisible();
    expect(main()).not.toHaveTextContent(/No data yet|Change the filters above/);
  });

  // A federator that gives no groups: no host has a rack or a hardware group.
  const NO_GROUPS = {
    [HOSTS]: () => json({ hosts: hosts.hosts.map(({ host, group }) => ({ host, group })) }),
  };

  it.each([
    ['rack=r99', 'racks'],
    ['hw=hw_dell_xe8640', 'hardware groups'],
  ])('says so of ?%s when no host has one', async (search, facts) => {
    await openLive(`/alerts?${search}`, NO_GROUPS);
    expect(card('Alerts').getByText(notKnown(facts))).toBeVisible();
  });

  it('does not say that a rack matches nothing while only another filter hides it', async () => {
    const racked = amAlert('NodeDown', { host: 'c017', rack: 'r01' });
    await openLive('/alerts?rack=r01', { ...NO_GROUPS, [ALERTS]: () => json([racked]) });
    expect(card('Alerts').getByText('NodeDown')).toBeVisible();
    const severities = within(screen.getByRole('group', { name: 'Severity' }));
    fireEvent.click(severities.getByRole('button', { name: /Critical/ }));
    expect(card('Alerts').getByText('Change the filters above.')).toBeVisible();
    expect(main()).not.toHaveTextContent('not known here');
  });

  it.each(['r01', 'rack_r01'])(
    'finds the alerts of a rack by the address rack=%s',
    async (rack) => {
      // The label gives the whole name of the group, and so may an address written before.
      const racked = amAlert('NodeDown', { host: 'c017', rack: 'rack_r01' });
      await openLive(`/alerts?rack=${rack}`, { [ALERTS]: () => json([racked]) });
      expect(card('Alerts').getByText('NodeDown')).toBeVisible();
    }
  );

  it('only says that no alert matches where the hosts have racks', async () => {
    await openLive('/alerts?rack=r99');
    expect(card('Alerts').getByText('Change the filters above.')).toBeVisible();
    expect(main()).not.toHaveTextContent('not known here');
  });
});
