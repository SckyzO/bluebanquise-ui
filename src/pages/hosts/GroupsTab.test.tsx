import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { filterInput } from '../../app/shortcuts';
import type { Host, ProbeGroup } from '../../data/model';
import { NODE_TEMPERATURE } from '../../data/promql';
import { createSimulatorSource } from '../../sim';
import { setWindowWidth } from '../../test-window';
import { GroupsTab, type GroupsView } from './GroupsTab';

const source = createSimulatorSource();
const { hosts } = source.getSnapshot();
let simulated: ProbeGroup[];
beforeAll(async () => {
  simulated = await source.queryProbeGroups();
});

const IN_MERGE_ORDER = [
  'fn_compute',
  'fn_gpu',
  'fn_storage',
  'fn_login',
  'fn_service',
  'fn_management',
  'hw_supermicro_as2125',
  'hw_dell_xe8640',
  'hw_dell_r760xd2',
  'hw_dell_r660',
  'os_rocky9',
  'rack_g03',
];

const custom = (over: Partial<ProbeGroup>): ProbeGroup => ({
  name: 'site_custom',
  kind: 'custom',
  hosts: ['c001', 'c002'],
  probes: [],
  driftCheck: null,
  onFail: null,
  sshUser: null,
  ...over,
});

/** The tab with its view kept, as the page does. */
function Kept(props: Omit<ComponentProps<typeof GroupsTab>, 'view' | 'onViewChange'>) {
  const [view, setView] = useState<GroupsView>({ kind: null, search: '', sort: null });
  return (
    <GroupsTab
      {...props}
      view={view}
      onViewChange={(change) => setView((current) => ({ ...current, ...change }))}
    />
  );
}

function renderTab(
  groups: ProbeGroup[] | null = simulated,
  error: string | null = null,
  among: readonly Host[] = hosts
) {
  const onRetry = vi.fn();
  // Opened with parameters, which the links must not keep.
  render(
    <MemoryRouter initialEntries={['/hosts?tab=groups&state=error&q=c0']}>
      <Kept groups={groups} hosts={among} error={error} onRetry={onRetry} />
    </MemoryRouter>
  );
  return { onRetry };
}

const bodyRows = () =>
  screen.queryAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0);
const cells = (row: HTMLElement) => within(row).getAllByRole('cell');
const names = () => bodyRows().map((row) => cells(row)[0]!.textContent);
const rowOf = (name: string) => bodyRows().find((row) => cells(row)[0]!.textContent === name)!;
/** What the row of a group says under a column. */
const cell = (group: string, column: string) => {
  const at = screen.getAllByRole('columnheader').findIndex((h) => h.textContent === column);
  return cells(rowOf(group))[at]!;
};
const chip = (name: string) => screen.getByRole('button', { name });
const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
    target: { value },
  });
const sortOn = (column: string) => fireEvent.click(screen.getByRole('button', { name: column }));
/** Looked up each time: Cosmos mounts a tooltip anew when it opens and when it closes. */
const tooltipOf = (el: Element) => document.getElementById(el.getAttribute('aria-describedby')!)!;

describe('the rows', () => {
  it('are the 12 groups, in the order written, which is the merge order', () => {
    renderTab();
    expect(names()).toEqual(IN_MERGE_ORDER);
    expect(screen.getByRole('table', { name: 'Groups' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Group',
      'Kind',
      'Hosts',
      'Probes and arguments',
      'Drift check',
      'On fail',
      'SSH user',
    ]);
  });

  it('say what a group sets, and what it does not', () => {
    renderTab();
    expect(cell('fn_gpu', 'Kind')).toHaveTextContent(/^Function$/);
    expect(cell('fn_gpu', 'Drift check')).toHaveTextContent(/^On$/);
    expect(cell('fn_gpu', 'On fail')).toHaveTextContent(/^Yes, drain$/);
    expect(cell('fn_gpu', 'SSH user')).toHaveTextContent(/^Not set$/);
    expect(cell('fn_storage', 'Drift check')).toHaveTextContent(/^Off$/);
    expect(cell('fn_storage', 'On fail')).toHaveTextContent(/^No$/);
    expect(cell('os_rocky9', 'Drift check')).toHaveTextContent(/^Not set$/);
    expect(cell('os_rocky9', 'SSH user')).toHaveTextContent(/^root$/);
  });

  it('list the probes in the order written, with their arguments', () => {
    renderTab();
    const probes = within(cell('fn_gpu', 'Probes and arguments')).getAllByRole('listitem');
    expect(probes.map((p) => p.textContent)).toEqual([
      'ssh_check_dmesg_errors crit',
      'ssh_check_fs_usage / 90',
      'ssh_check_services sshd,slurmd,nvidia-persistenced',
      'ssh_check_gpu_nvidia 85',
      'ssh_check_ib_errors',
      `check_prometheus@node_temperature '${NODE_TEMPERATURE}' above 95, runs on the management host`,
    ]);
  });

  it('say None of its own for a group with no probe', () => {
    renderTab([custom({ driftCheck: false })]);
    expect(cell('site_custom', 'Probes and arguments')).toHaveTextContent(/^None of its own$/);
    expect(cell('site_custom', 'Drift check')).toHaveTextContent(/^Off$/);
  });

  it('tell a probe that runs on the management host by a dash and in words, once', () => {
    renderTab();
    const [bmc, disk] = within(cell('hw_dell_r760xd2', 'Probes and arguments')).getAllByText(
      /^(ssh_)?check_/
    );
    expect(bmc).toHaveClass('border-dashed');
    expect(bmc).toHaveAttribute('tabindex', '0');
    expect(bmc).toHaveTextContent(/^check_bmc 24, runs on the management host$/);
    expect(within(bmc!).getByText(', runs on the management host')).toHaveClass('sr-only');
    // The tooltip has its text for all, but does not describe the chip: it would be read twice.
    const tooltip = () => tooltipOf(bmc!.parentElement!);
    expect(tooltip()).toHaveAccessibleName('Runs on the management host');
    act(() => bmc!.focus());
    expect(tooltip()).toHaveClass('opacity-100');
    expect(bmc).not.toHaveAccessibleDescription();
    expect(disk).toHaveTextContent(/^ssh_check_disk_smart$/);
    expect(disk).not.toHaveClass('border-dashed');
    expect(disk).not.toHaveAttribute('aria-describedby');
  });
});

describe('a probe that some hosts could not check', () => {
  const PROBE = 'check_prometheus@node_temperature';
  const silent = (count: number) => {
    const names = simulated.find((g) => g.name === 'fn_gpu')!.hosts.slice(0, count);
    return hosts.map((h) => (names.includes(h.name) ? { ...h, notChecked: [PROBE] } : h));
  };
  const chipOf = (group: string) =>
    within(cell(group, 'Probes and arguments'))
      .getAllByRole('listitem')
      .find((li) => li.textContent.includes(PROBE))!;

  it('says on how many, in amber, on the chip of the group that sets it', () => {
    renderTab(simulated, null, silent(64));
    const count = screen.getByText('Not checked on 64 hosts');
    expect(chipOf('fn_gpu')).toContainElement(count);
    expect(count.closest('.bg-amber-100')).toHaveClass('text-amber-700', 'dark:text-amber-400');
    // Read after the probe and where it runs, each apart from the next.
    expect(chipOf('fn_gpu')).toHaveTextContent(
      /above 95, runs on the management host, Not checked on 64 hosts$/
    );
  });

  it('starts where the text starts when it wraps: the gap is of the chip, not of the badge', () => {
    renderTab(simulated, null, silent(64));
    const badge = screen.getByText('Not checked on 64 hosts').closest('.bg-amber-100')!;
    expect(badge.className).not.toMatch(/(^| )(ms|ml|mx)-/);
    expect(badge.parentElement).toHaveClass('inline-flex', 'flex-wrap', 'gap-x-1.5');
    // The probe and its arguments are one item, and wrap as one text.
    const text = badge.parentElement!.firstElementChild!;
    expect(text).toHaveTextContent(/^check_prometheus@node_temperature .* above 95$/);
    // A chip with no count is as it was.
    expect(chipOf('fn_gpu').parentElement!.querySelector('li')!.firstElementChild).toHaveClass(
      'inline-block'
    );
  });

  it('says one host as one', () => {
    renderTab(simulated, null, silent(1));
    expect(chipOf('fn_gpu')).toHaveTextContent(/, Not checked on 1 host$/);
  });

  it('counts a host for the group whose arguments apply to it, not for one it overrides', () => {
    const [first, second, ...others] = simulated.find((g) => g.name === 'fn_gpu')!.hosts;
    const probes = [{ id: PROBE, args: "'up' above 80" }];
    const over = custom({ name: 'gpu_hot', hosts: [first!, second!], probes });
    renderTab([...simulated, over], null, silent(3));
    expect(others).toHaveLength(62);
    expect(chipOf('fn_gpu')).toHaveTextContent(/, Not checked on 1 host$/);
    expect(chipOf('gpu_hot')).toHaveTextContent(/, Not checked on 2 hosts$/);
  });

  it('follows the passes while the tab is open', () => {
    const tab = (count: number) => (
      <MemoryRouter>
        <Kept groups={simulated} hosts={silent(count)} error={null} onRetry={() => {}} />
      </MemoryRouter>
    );
    const { rerender } = render(tab(1));
    rerender(tab(2));
    expect(chipOf('fn_gpu')).toHaveTextContent(/, Not checked on 2 hosts$/);
    rerender(tab(0));
    expect(chipOf('fn_gpu')).not.toHaveTextContent('Not checked');
  });

  it('says nothing where every host checked its probes', () => {
    renderTab();
    expect(screen.queryByText(/Not checked/)).toBeNull();
  });

  it('says it on a card too', () => {
    setWindowWidth(390);
    renderTab(simulated, null, silent(64));
    const cards = within(screen.getByRole('list', { name: 'Groups' }));
    expect(cards.getByText('Not checked on 64 hosts')).toBeInTheDocument();
  });
});

describe('the cards of a phone', () => {
  it('are the groups in the same order, named by a link, with what each sets', () => {
    setWindowWidth(390);
    renderTab();
    const cards = within(screen.getByRole('list', { name: 'Groups' }))
      .getAllByRole('listitem')
      .filter((li) => li.dataset.rowKey !== undefined);
    expect(cards.map((c) => c.dataset.rowKey)).toEqual(IN_MERGE_ORDER);
    const gpu = within(cards[1]!);
    expect(gpu.getByRole('link', { name: 'fn_gpu' })).toHaveAttribute(
      'href',
      '/hosts?group=fn_gpu'
    );
    expect(gpu.getAllByRole('term').map((t) => t.textContent)).toEqual([
      'Kind',
      'Hosts',
      'Probes',
      'Drift check',
      'On fail',
      'SSH user',
    ]);
  });
});

describe('the on-fail command', () => {
  it('shows in full on keyboard focus', () => {
    renderTab();
    const yes = within(cell('fn_gpu', 'On fail')).getByText('Yes, drain');
    expect(tooltipOf(yes)).toHaveTextContent(
      'sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain reason="supervision: $SUPERVISION_PROBES"'
    );
    expect(tooltipOf(yes)).toHaveClass('opacity-0');
    expect(yes).toHaveAttribute('tabindex', '0');
    act(() => yes.focus());
    expect(yes).toHaveFocus();
    expect(tooltipOf(yes)).toHaveClass('opacity-100');
  });

  it('is only Yes when it does not drain a Slurm node', () => {
    renderTab([custom({ onFail: '/usr/local/bin/page-someone' })]);
    expect(cell('site_custom', 'On fail')).toHaveTextContent(/^Yes$/);
    expect(tooltipOf(screen.getByText('Yes'))).toHaveTextContent(
      /^\/usr\/local\/bin\/page-someone$/
    );
  });
});

describe('the links to the hosts of a group', () => {
  it('go from its name and from its count, with no other parameter', () => {
    renderTab();
    const links = within(rowOf('rack_g03')).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['rack_g03', '/hosts?group=rack_g03'],
      ['16 hosts', '/hosts?group=rack_g03'],
    ]);
  });

  it('count one host as one, and keep the name whole in the URL', () => {
    renderTab([custom({ name: 'a&b', hosts: ['c001'] })]);
    expect(screen.getByRole('link', { name: '1 host' })).toHaveAttribute(
      'href',
      '/hosts?group=a%26b'
    );
  });
});

describe('the kind chips', () => {
  it('count the groups of each kind and keep one kind at a time', () => {
    renderTab();
    const kinds = within(screen.getByRole('group', { name: 'Kind' })).getAllByRole('button');
    expect(kinds.map((b) => b.textContent)).toEqual([
      'All (12)',
      'Function (6)',
      'Hardware (4)',
      'OS (1)',
      'Custom (1)',
    ]);
    expect(chip('All (12)')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(chip('Hardware (4)'));
    expect(names()).toEqual(IN_MERGE_ORDER.slice(6, 10));
    expect(chip('Hardware (4)')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('All (12)')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(chip('OS (1)'));
    expect(names()).toEqual(['os_rocky9']);
    expect(chip('Hardware (4)')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(chip('All (12)'));
    expect(names()).toEqual(IN_MERGE_ORDER);
  });

  it('bring every group back when the pressed one is clicked again', () => {
    renderTab();
    fireEvent.click(chip('Custom (1)'));
    expect(names()).toEqual(['rack_g03']);
    fireEvent.click(chip('Custom (1)'));
    expect(names()).toEqual(IN_MERGE_ORDER);
    expect(chip('All (12)')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('the search', () => {
  it('looks in the names of the probes and of the groups', () => {
    renderTab();
    search('pcie');
    expect(names()).toEqual(['hw_dell_xe8640']);
    search('RACK_');
    expect(names()).toEqual(['rack_g03']);
  });

  it('is the filter the / key reaches', () => {
    renderTab();
    expect(filterInput()).toBe(
      screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })
    );
    expect(filterInput()).toHaveAttribute('placeholder', 'Search groups and probes…');
  });

  it('combines with the kind, and says when nothing matches', () => {
    renderTab();
    fireEvent.click(chip('OS (1)'));
    search('pcie');
    expect(
      bodyRows()
        .map((r) => r.textContent)
        .join()
    ).not.toContain('hw_dell_xe8640');
    expect(screen.getByText('No group matches these filters')).toBeInTheDocument();
    expect(screen.getByText('Clear the search or the kind chip to see more.')).toBeInTheDocument();
  });
});

describe('Clear filters', () => {
  it('empties the search and lets go of the kind', () => {
    renderTab();
    fireEvent.click(chip('OS (1)'));
    search('pcie');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('');
    expect(chip('All (12)')).toHaveAttribute('aria-pressed', 'true');
    expect(names()).toEqual(IN_MERGE_ORDER);
  });

  it('is not what emptying the search by hand does: the kind stays', () => {
    renderTab();
    fireEvent.click(chip('OS (1)'));
    search('pcie');
    search('');
    expect(names()).toEqual(['os_rocky9']);
  });
});

describe('the sort', () => {
  it('orders the groups by name, kind or number of hosts, and leaves the data alone', () => {
    const given = [...simulated];
    renderTab(simulated);
    sortOn('Group');
    expect(names()).toEqual([...IN_MERGE_ORDER].sort());
    sortOn('Hosts');
    expect(names()[0]).toBe('fn_management');
    expect(names().at(-1)).toBe('os_rocky9');
    sortOn('Kind');
    // In the order of the chips, which is not the order of the labels.
    expect(names()[0]).toBe('fn_compute');
    expect(names().at(-1)).toBe('rack_g03');
    sortOn('Kind');
    expect(names()[0]).toBe('rack_g03');
    expect(names()[1]).toBe('os_rocky9');
    expect(simulated).toEqual(given);
    // Only these three sort.
    expect(within(screen.getAllByRole('columnheader')[3]!).queryByRole('button')).toBeNull();
  });

  it('gives the merge order back on the third click', () => {
    renderTab();
    sortOn('Group');
    sortOn('Group');
    expect(names()).toEqual([...IN_MERGE_ORDER].sort().reverse());
    sortOn('Group');
    expect(names()).toEqual(IN_MERGE_ORDER);
  });
});

describe('without the groups', () => {
  it('shows the loading table, and counts nothing', () => {
    renderTab(null);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(chip('All')).toBeInTheDocument();
    expect(screen.queryByText('No group matches these filters')).toBeNull();
  });

  it('shows the error in place of the table, and Retry asks again', () => {
    const { onRetry } = renderTab(null, 'The groups are away.');
    expect(screen.getByText('Could not read the groups')).toBeInTheDocument();
    expect(screen.getByText('The groups are away.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    // The button goes with the error: the list, which stays, has the focus.
    expect(screen.getByRole('group', { name: 'Group list' })).toHaveFocus();
  });

  it('says so when no group sets anything', () => {
    renderTab([]);
    expect(screen.getByText('No group sets a probe')).toBeInTheDocument();
  });
});
