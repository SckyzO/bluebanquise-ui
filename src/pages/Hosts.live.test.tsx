import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import hosts from '../live/fixtures/hosts.json';
import {
  absent,
  down,
  hang,
  HOSTS,
  json,
  PROBE_GROUPS,
  SUMMARIES,
  summaryNow,
} from '../live/fixtures/site';
import { forbidden, openLive, PACKS_DOWN, pass, SECOND } from './fixtures/livePage';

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
const columns = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const bodyRows = () =>
  screen.getAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0);
const column = (name: string) => {
  const i = columns().indexOf(name);
  return bodyRows().map((row) => within(row).getAllByRole('cell')[i]!.textContent);
};
/** The line under the title. */
const description = () =>
  screen.getByRole('heading', { level: 1, name: 'Hosts' }).parentElement!.textContent;
const groupsTab = () => screen.queryByRole('tab', { name: /^Groups/ });

const BOTH = ['operator', 'viewer'] as const;
const VIEWER = 'Host pages need the operator level, as in the BlueBanquise packs.';
const ALL_COLUMNS = ['Host', 'State', 'Group', 'Rack', 'Supervision', 'Power', 'Slurm'];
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

  it('says that it waits, with every pack silent', async () => {
    await openLive('/hosts', PACKS_DOWN, role);
    expect(description()).toBe(header('6 hosts. No answer yet from Supervision.'));
    expect(main()).not.toHaveTextContent('need a look');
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
      expect(main()).not.toHaveTextContent(/\d hosts|need a look|No host matches|\(\d+\)/);
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.queryByRole('tab', { name: /^Hosts\d/ })).toBeNull();
    }
  );
});

describe('the probe groups of a live site', () => {
  it.each([
    ['api/groups', TODAY],
    ['Supervision', { [SUMMARIES.supervision]: absent, [PROBE_GROUPS]: absent }],
  ])('have no tab and no count on a site without %s', async (_, answers) => {
    await openLive('/hosts?tab=groups', answers);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(6);
  });

  it('say why the hosts of a group are not listed there, with nothing to try again', async () => {
    const { router } = await openLive('/hosts?group=fn_gpu', TODAY);
    expect(main()).toHaveTextContent('Could not read the groupsSupervision answered HTTP 404.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Remove Group/ }));
    await pass(SECOND);
    expect(router.state.location.search).toBe('');
    expect(bodyRows()).toHaveLength(6);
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
