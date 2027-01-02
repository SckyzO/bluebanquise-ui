import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openProbePanel } from '../components/probes/fixtures/openPanel';
import hosts from '../live/fixtures/hosts.json';
import {
  absent,
  down,
  hang,
  HOSTS,
  json,
  PROBE_GROUPS,
  routesOf,
  SUMMARIES,
  summaryNow,
} from '../live/fixtures/site';
import {
  forbidden,
  maintenances,
  openLive,
  OUTAGE,
  OUTAGE_TIMEOUT,
  PACKS_DOWN,
  pass,
  SECOND,
} from './fixtures/livePage';
import { setWindowWidth } from '../test-window';

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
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
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
/** The names of the columns, without the one of the boxes, which has none. */
const columns = () => headers().filter((name) => name !== '');
const bodyRows = () =>
  screen.getAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0);
const column = (name: string) => {
  const i = headers().indexOf(name);
  return bodyRows().map((row) => within(row).getAllByRole('cell')[i]!.textContent);
};
/** The line under the title. */
const description = () =>
  screen.getByRole('heading', { level: 1, name: 'Hosts' }).parentElement!.textContent;
const groupsTab = () => screen.queryByRole('tab', { name: /^Groups/ });
const chips = () =>
  within(screen.getByRole('group', { name: 'State' }))
    .getAllByRole('button')
    .map((b) => b.textContent);
const filterBy = (name: string, value: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Filter ${name}` }));
  fireEvent.click(screen.getByRole('checkbox', { name: value }));
};
const MINUTE = 60 * SECOND;

const BOTH = ['operator', 'viewer'] as const;
const VIEWER = 'Host pages need the operator level, as in the BlueBanquise packs.';
const ALL_COLUMNS = [
  'Host',
  'State',
  'For',
  'Reason',
  'Supervision',
  'Power',
  'Slurm',
  'Group',
  'Rack',
];
const GROUPS_REFUSED = "Your account cannot read the groups' probes.";

/** What a site has today: a federator with no groups, and no route for the probe groups. */
const TODAY = {
  [HOSTS]: () => json({ hosts: hosts.hosts.map(({ host, group }) => ({ host, group })) }),
  [PROBE_GROUPS]: absent,
};

describe.each(BOTH)('the hosts of a live site, as %s', (role) => {
  const operates = role === 'operator';
  /** The header with this count, the viewer's sentence after it. */
  const header = (count: string) =>
    operates ? `Hosts${count}` : `Hosts${count.replace(/\.$/, '')}. ${VIEWER}`;

  it('lists them with what each pack says', async () => {
    const { asked } = await openLive('/hosts', {}, role);
    expect(columns()).toEqual(ALL_COLUMNS);
    expect(bodyRows()).toHaveLength(6);
    expect(description()).toBe(header('6 hosts, 3 need a look'));
    expect(groupsTab() !== null).toBe(operates);
    expect(asked.includes(PROBE_GROUPS)).toBe(operates);
  });

  it('lists them on a site as it is today', async () => {
    await openLive('/hosts?tab=groups', TODAY, role);
    expect(columns()).toEqual(ALL_COLUMNS.filter((c) => c !== 'Rack'));
    expect(bodyRows()).toHaveLength(6);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(main()).not.toHaveTextContent(/Could not read|cannot read/);
  });

  it.each([
    ['supervision', 'Supervision'],
    ['operation', 'Power'],
    ['slurm', 'Slurm'],
  ] as const)('has no column of the %s pack on a site without it', async (pack, name) => {
    await openLive('/hosts', { [SUMMARIES[pack]]: absent }, role);
    expect(columns()).toEqual(ALL_COLUMNS.filter((c) => c !== name));
    expect(bodyRows()).toHaveLength(6);
  });

  it.each([
    ['are silent', down],
    ['refuse the account', forbidden],
  ])('states no power and no state of Slurm while those packs %s', async (_, answer) => {
    await openLive('/hosts', { [SUMMARIES.operation]: answer, [SUMMARIES.slurm]: answer }, role);
    await pass(40 * SECOND);
    expect(column('Power')).toEqual(Array(6).fill('Unknown'));
    // Not "—", which says that a host is not a Slurm node.
    expect(column('Slurm')).toEqual(Array(6).fill('Unknown'));
  });

  it.each([
    ['silent', down, 'No answer yet from Supervision.'],
    ['refused', forbidden, 'Your account cannot read Supervision.'],
  ])(
    'counts no host that needs a look while Supervision is %s since the opening',
    async (_, answer, reason) => {
      await openLive('/hosts', { [SUMMARIES.supervision]: answer }, role);
      expect(description()).toBe(header(`6 hosts. ${reason}`));
      expect(bodyRows()).toHaveLength(6);
      expect(column('Supervision')).toEqual(Array(6).fill('Unknown'));
      expect(column('State')).not.toContain('OK');
    }
  );

  it('calls no host out of Slurm while the summary of Slurm names none', async () => {
    const started = () => json({ ...summaryNow('slurm'), hosts: {} });
    await openLive('/hosts', { [SUMMARIES.slurm]: started }, role);
    expect(column('Slurm')).toEqual(Array(6).fill('Unknown'));
  });

  it('says since when and why a host is in maintenance, as far as the account may read', async () => {
    const site = maintenances({ c214: 'jdoe' });
    const { asked } = await openLive('/hosts?nodes=c214', site, role);
    await pass(5 * SECOND);
    expect(column('State')).toEqual(['Maintenance']);
    expect(column('For')).toEqual([operates ? '30 min' : '—unknown']);
    expect(column('Reason')).toEqual([operates ? 'why' : 'In maintenance']);
    expect(asked.includes(routesOf('c214').detail)).toBe(operates);
  });

  it('waits for Supervision under a state filter that matches nothing', async () => {
    await openLive('/hosts?state=ok', { [SUMMARIES.supervision]: down }, role);
    expect(description()).toBe(header('0 of 6 hosts. No answer yet from Supervision.'));
    expect(main()).toHaveTextContent('No data yetNo answer yet from Supervision.');
    expect(screen.queryByText('No host matches these filters')).toBeNull();
  });

  it('lists what the other packs put aside, on the link of the watch list', async () => {
    await openLive('/hosts?state=error,maintenance', { [SUMMARIES.supervision]: down }, role);
    expect(column('Host')).toEqual(['c330', 'c017', 'c212']);
    expect(description()).toBe(header('3 of 6 hosts. No answer yet from Supervision.'));
  });

  it('says that it waits, with every pack silent, and counts no state', async () => {
    await openLive('/hosts', PACKS_DOWN, role);
    expect(description()).toBe(header('6 hosts. No answer yet from Supervision.'));
    expect(main()).not.toHaveTextContent('need a look');
    expect(chips()).toEqual(['Error', 'Unknown', 'Maintenance', 'OK']);
  });

  it('has no state at all on a site with no pack', async () => {
    const none = Object.fromEntries(Object.values(SUMMARIES).map((url) => [url, absent]));
    await openLive('/hosts?state=error', none, role);
    expect(columns()).toEqual(['Host', 'Group', 'Rack']);
    expect(screen.queryByRole('group', { name: 'State' })).toBeNull();
    expect(bodyRows()).toHaveLength(6);
    expect(description()).toBe(header('6 hosts'));
  });

  it('speaks of no state chip where there is none', async () => {
    const none = Object.fromEntries(Object.values(SUMMARIES).map((url) => [url, absent]));
    await openLive('/hosts?q=zzz', none, role);
    expect(main()).toHaveTextContent(
      'No host matches these filtersClear the search, the node set or the column filters to see more.'
    );
  });

  it.each([
    ['Supervision', SUMMARIES.supervision],
    ['Operation', SUMMARIES.operation],
    ['Slurm', SUMMARIES.slurm],
    ['the host list', HOSTS],
  ])('says that what it shows is old once %s refuses', OUTAGE, async (source, url) => {
    const { answers } = await openLive('/hosts', {}, role);
    expect(main()).not.toHaveTextContent('Could not refresh');
    answers[url] = forbidden;
    await pass(11 * MINUTE);
    expect(
      screen.getByText(`Could not refresh: Your account cannot read ${source}.`)
    ).toBeVisible();
    expect(bodyRows()).toHaveLength(6);
  });

  it('leaves a silence to the banner', OUTAGE, async () => {
    const { answers } = await openLive('/hosts', {}, role);
    Object.assign(answers, PACKS_DOWN, { [HOSTS]: down });
    await pass(11 * MINUTE);
    expect(screen.getByRole('alert')).toHaveTextContent('have not answered');
    expect(main()).not.toHaveTextContent('Could not refresh');
  });

  it('names no pack left out before there is a host', async () => {
    await openLive('/hosts', { [HOSTS]: down, [SUMMARIES.slurm]: down }, role);
    await pass(31 * SECOND);
    expect(main()).not.toHaveTextContent('State without');
  });

  it('says that the state does without a pack that does not answer', OUTAGE, async () => {
    const drained = { c018: { state: 'maintenance', text: 'drained: [jdoe] DIMM swap' } } as const;
    const { answers } = await openLive(
      '/hosts',
      { [SUMMARIES.slurm]: () => json(summaryNow('slurm', drained)) },
      role
    );
    expect(main()).toHaveTextContent('6 hosts, 4 need a look');
    expect(main()).not.toHaveTextContent('State without');
    answers[SUMMARIES.slurm] = down;
    await pass(62 * SECOND);
    expect(main()).toHaveTextContent('6 hosts, 3 need a look');
    expect(screen.getByText('State without Slurm (unavailable).')).toBeVisible();
  });

  it.each([
    ['Supervision', SUMMARIES.supervision, 'OK'],
    ['Power', SUMMARIES.operation, 'On'],
    ['Slurm', SUMMARIES.slurm, 'Drained'],
  ])('waits under the %s filter while its pack has never answered', async (name, url, value) => {
    const pack = name === 'Power' ? 'Operation' : name;
    await openLive('/hosts', { [url]: down }, role);
    filterBy(name, value);
    expect(main()).toHaveTextContent(`No data yetNo answer yet from ${pack}.`);
    expect(screen.queryByText('No host matches these filters')).toBeNull();
  });

  it('lists its hosts once the column of the filter has gone', OUTAGE, async () => {
    const { answers } = await openLive('/hosts', {}, role);
    filterBy('Power', 'On');
    expect(bodyRows()).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeInTheDocument();
    answers[SUMMARIES.operation] = absent;
    await pass(150 * SECOND);
    expect(columns()).not.toContain('Power');
    expect(bodyRows()).toHaveLength(6);
    // Nor does the table still name the filter.
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
    // Back, the column has none.
    answers[SUMMARIES.operation] = () => json(summaryNow('operation'));
    await pass(150 * SECOND);
    expect(columns()).toContain('Power');
    expect(bodyRows()).toHaveLength(6);
  });

  it('says no power state that is old', async () => {
    const old = () => {
      const summary = summaryNow('operation');
      const aged = <T extends { as_of: number }>(a: T): T => ({ ...a, as_of: a.as_of - 3600 });
      const all = Object.entries(summary.hosts).map(([name, h]) => [name, aged(h)] as const);
      return json({ ...aged(summary), hosts: Object.fromEntries(all) });
    };
    await openLive('/hosts', { [SUMMARIES.operation]: old }, role);
    expect(column('Power')).toEqual(Array(6).fill('Unknown'));
  });

  it.each(['', '?state=error', '?group=fn_gpu', '?nodes=c[017-018]'])(
    'has no count and no verdict before the host list answers, on /hosts%s',
    async (search) => {
      await openLive(`/hosts${search}`, { [HOSTS]: hang }, role);
      expect(main()).toHaveTextContent('No data yetNo answer yet from the host list.');
      expect(main()).not.toHaveTextContent(
        /\d hosts|need a look|No host matches|Not in the inventory|\(\d+\)/
      );
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.queryByRole('tab', { name: /^Hosts\d/ })).toBeNull();
    }
  );
});

describe('the node set of a link on a phone', () => {
  it('names no host as gone before the host list answers', async () => {
    setWindowWidth(390);
    await openLive('/hosts?nodes=c[017-018]', { [HOSTS]: hang });
    expect(main()).toHaveTextContent('No data yetNo answer yet from the host list.');
    expect(main()).not.toHaveTextContent('Not in the inventory');
  });
});

describe('the probe groups of a live site', () => {
  it.each([
    ['api/groups', TODAY],
    ['Supervision', { [SUMMARIES.supervision]: absent, [PROBE_GROUPS]: absent }],
  ])('have no tab and no count on a site without %s', async (_, answers) => {
    await openLive('/hosts?tab=groups', answers);
    expect(groupsTab()).toBeNull();
    expect(screen.getByRole('table', { name: 'Hosts' })).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(6);
  });

  it('say why the hosts of a group are not listed there, with nothing to try again', async () => {
    const { router } = await openLive('/hosts?group=fn_gpu', TODAY);
    expect(main()).toHaveTextContent(
      "Could not read the groupsThis site does not give the groups' probes."
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Remove Group/ }));
    await pass(SECOND);
    expect(router.state.location.search).toBe('');
    expect(bodyRows()).toHaveLength(6);
  });

  it.each([
    ['racks', {}, ['Hosts6', 'Racks5']],
    // Its tabs go with the groups.
    ['no rack', { [HOSTS]: TODAY[HOSTS] }, []],
  ])('leave the table under the reader when a site with %s has none', async (_, answers, left) => {
    const late = async () => {
      await new Promise((resolve) => setTimeout(resolve, 4 * SECOND));
      return new Response('', { status: 404 });
    };
    await openLive('/hosts', { ...answers, [PROBE_GROUPS]: late });
    expect(groupsTab()).toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: 'Hosts' })).toContainElement(
      screen.getByRole('table')
    );
    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    const search = screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ });
    search.focus();
    await pass(5 * SECOND);
    expect(screen.queryAllByRole('tab').map((t) => t.textContent)).toEqual(left);
    expect(screen.queryAllByRole('tabpanel')).toHaveLength(left.length > 0 ? 1 : 0);
    expect(search).toHaveFocus();
    expect(screen.getByRole('columnheader', { name: 'Group' })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );
  });

  it('that the account cannot read are said to be, on the list and on their tab', async () => {
    await openLive('/hosts', { [PROBE_GROUPS]: forbidden });
    expect(screen.getByText(GROUPS_REFUSED)).toBeVisible();
    expect(bodyRows()).toHaveLength(6);
    expect(screen.queryByText(/has not answered/)).toBeNull();
    fireEvent.click(groupsTab()!);
    await pass(SECOND);
    expect(main()).toHaveTextContent(`Could not read the groups${GROUPS_REFUSED}`);
  });

  it('that the account cannot read are said to be, under the group of a link', async () => {
    await openLive('/hosts?group=fn_gpu', { [PROBE_GROUPS]: forbidden });
    expect(screen.getAllByText(GROUPS_REFUSED)).toHaveLength(1);
  });
});

describe('Add a probe on a live site', () => {
  const button = () => screen.queryByRole('button', { name: 'Add a probe' });

  it('is on the hosts of a site as it is today, for an operator', async () => {
    await openLive('/hosts', TODAY);
    expect(button()).toBeInTheDocument();
  });

  it('is nowhere for a viewer', async () => {
    await openLive('/hosts', TODAY, 'viewer');
    expect(button()).toBeNull();
  });

  it('is nowhere on a site without Supervision, which would run no probe', async () => {
    await openLive('/hosts', { [SUMMARIES.supervision]: absent, [PROBE_GROUPS]: absent });
    expect(bodyRows()).toHaveLength(6);
    expect(button()).toBeNull();
  });

  it(
    'keeps its panel, with what was typed, whatever is read again behind it',
    async () => {
      const { answers } = await openLive('/hosts', TODAY);
      const panel = await openProbePanel();
      fireEvent.change(panel.getByRole('textbox', { name: 'Arguments' }), {
        target: { value: '/ 95' },
      });
      answers[HOSTS] = () => json({ hosts: hosts.hosts.slice(1) });
      await pass(11 * MINUTE);
      expect(bodyRows()).toHaveLength(5);
      Object.assign(answers, PACKS_DOWN, { [HOSTS]: down });
      await pass(11 * MINUTE);
      expect(panel.getByRole('textbox', { name: 'Arguments' })).toHaveValue('/ 95');
    },
    OUTAGE_TIMEOUT
  );
});
