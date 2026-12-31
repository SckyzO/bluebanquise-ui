import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import type { ProbeConfig } from '../../data/model';
import { NODE_TEMPERATURE } from '../../data/promql';
import { createSimulatorSource } from '../../sim';
import { ProbeSources } from './ProbeSources';

const supervisionOf = (name: string) =>
  wholeDetail(createSimulatorSource().hostDetail(name)).supervision;

function renderCard(name: string, change: Partial<ProbeConfig> = {}) {
  const { config, probes } = supervisionOf(name);
  render(
    <ProbeSources
      host={name}
      config={{ ...config, ...change }}
      checks={probes.length}
      lit={null}
      onLight={() => {}}
    />
  );
  return { card: screen.getByRole('region', { name: 'Where the probes come from' }) };
}

const blocks = (card: HTMLElement) =>
  [...within(card).getByRole('list', { name: 'Groups, in merge order' }).children] as HTMLElement[];

/** The value of a row of the Result box. */
const result = (card: HTMLElement, term: string) =>
  within(card).getByText(term, { selector: 'dt' }).nextElementSibling;

describe('ProbeSources', () => {
  it('lists the groups of g042 in merge order, with their kinds and host counts', () => {
    const { card } = renderCard('g042');
    expect(card).toHaveTextContent(
      "g042's groups, in merge order. For one probe name the later group wins."
    );
    const [gpu, hw, os, rack, ...rest] = blocks(card);
    expect(rest).toEqual([]);
    expect(gpu).toHaveTextContent(/^1fn_gpuFunction64 hosts of fn_gpu/);
    expect(hw).toHaveTextContent(/^2hw_dell_xe8640Hardware64 hosts of hw_dell_xe8640/);
    expect(os).toHaveTextContent(/^3os_rocky9OS488 hosts of os_rocky9/);
    expect(rack).toHaveTextContent(/^4rack_g03Custom16 hosts of rack_g03/);
  });

  it('links each host count to the hosts of the group, the first focus stop of its block', () => {
    const { card } = renderCard('g042');
    const stops = blocks(card).map((block) =>
      [...block.querySelectorAll('a, button, [tabindex]')].map((e) => [
        e.textContent,
        e.getAttribute('href'),
      ])
    );
    const { value } = supervisionOf('g042').config.onFail!;
    expect(stops).toEqual([
      [
        ['64 hosts of fn_gpu', '/hosts?group=fn_gpu'],
        // The on-fail command, whose tooltip opens on focus.
        [value, null],
      ],
      [['64 hosts of hw_dell_xe8640', '/hosts?group=hw_dell_xe8640']],
      [['488 hosts of os_rocky9', '/hosts?group=os_rocky9']],
      [['16 hosts of rack_g03', '/hosts?group=rack_g03']],
    ]);
  });

  it('says which value wins and which it overrides', () => {
    const { card } = renderCard('g042');
    const [gpu, , , rack] = blocks(card);
    expect(within(gpu).getByText('rack_g03 wins')).toBeInTheDocument();
    expect(within(rack).getByText('overrides fn_gpu')).toBeInTheDocument();
    expect(within(card).getAllByText('on the management host')).toHaveLength(2);
  });

  it('gives a query whole, and wraps it anywhere rather than widen the page', () => {
    const { card } = renderCard('g042');
    const args = within(card).getByText(`'${NODE_TEMPERATURE}' above 95`);
    expect(args.parentElement).toHaveTextContent(/^check_prometheus@node_temperature 'max by/);
    expect(args.parentElement).toHaveClass('min-w-0', 'wrap-anywhere');
  });

  it('says it of any probe that does not run over SSH, once it wins', () => {
    const { config } = supervisionOf('g042');
    const { card } = renderCard('g042', {
      probes: [
        ...config.probes,
        {
          id: 'check_switch_port',
          args: { value: '', group: 'rack_g03', overrides: [{ group: 'fn_gpu', value: '1' }] },
        },
      ],
    });
    const [gpu, hw, , rack] = blocks(card);
    const where = (block: HTMLElement) =>
      within(block)
        .queryAllByText('on the management host')
        .map((e) => e.closest('li')!.textContent);
    expect(where(gpu)).toEqual([expect.stringMatching(/^check_prometheus@node_temperature/)]);
    expect(where(hw)).toEqual([expect.stringMatching(/^check_bmc/)]);
    expect(where(rack)).toEqual([expect.stringMatching(/^check_switch_port/)]);
  });

  it('says overridden to a screen reader', () => {
    const { card } = renderCard('g042');
    const line = within(card).getByText('rack_g03 wins').closest('li');
    expect(line).toHaveTextContent('ssh_check_fs_usage / 90 overridden, rack_g03 wins');
    expect(line!.querySelector('s')).toHaveTextContent('ssh_check_fs_usage / 90');
  });

  it('sums up the result, each setting with its group', () => {
    const { card } = renderCard('g042');
    expect(result(card, 'Result')).toHaveTextContent(/^11 checks$/);
    expect(result(card, 'Drift check')).toHaveTextContent(/^On, from fn_gpu$/);
    expect(result(card, 'On fail')).toHaveTextContent(/^drain, from fn_gpu$/);
    expect(result(card, 'SSH user')).toHaveTextContent(/^root, from os_rocky9$/);
  });

  it("says none and the role's default on a management host", () => {
    const { card } = renderCard('mg1');
    expect(result(card, 'On fail')).toHaveTextContent(/^None$/);
    expect(result(card, 'Drift check')).toHaveTextContent(/^Off, the role's default$/);
  });

  it('does not call another on-fail command a drain', () => {
    const { card } = renderCard('g042', {
      onFail: { value: '/usr/local/bin/page-me', group: 'fn_gpu', overrides: [] },
    });
    expect(result(card, 'On fail')).toHaveTextContent(/^Yes, from fn_gpu$/);
  });

  it('gives the place of each group in the inventory', () => {
    const { card } = renderCard('g042');
    expect(
      within(card)
        .getAllByText(/^bluebanquise_supervision_checks\./)
        .map((e) => e.textContent)
    ).toEqual([
      'bluebanquise_supervision_checks.fn_gpu',
      'bluebanquise_supervision_checks.hw_dell_xe8640',
      'bluebanquise_supervision_checks.os_rocky9',
      'bluebanquise_supervision_checks.rack_g03',
    ]);
  });

  it('shows the SSH gate only when the pack runs it', () => {
    const { card } = renderCard('g042');
    expect(within(card).getByText('Built in')).toBeInTheDocument();
    expect(within(card).getByText('the SSH gate, on every host')).toBeInTheDocument();
  });

  it('leaves the SSH gate out when nothing needs it', () => {
    const { card } = renderCard('g042', { gate: false });
    expect(within(card).queryByText('Built in')).toBeNull();
  });

  it('shows the whole on-fail command on keyboard focus', () => {
    const { card } = renderCard('g042');
    const { value } = supervisionOf('g042').config.onFail!;
    const command = within(card).getByText(value);
    expect(command).toHaveAttribute('tabindex', '0');
    // Looked up each time: it is another element once open.
    const tooltip = () => document.getElementById(command.getAttribute('aria-describedby')!)!;
    expect(tooltip()).toHaveTextContent(value);
    expect(tooltip()).toHaveClass('opacity-0');
    fireEvent.focus(command);
    expect(tooltip()).toHaveClass('opacity-100');
  });

  it('strikes an overridden command, drift check and SSH user as it does a probe', () => {
    const { card } = renderCard('g042', {
      driftCheck: {
        value: false,
        group: 'rack_g03',
        overrides: [{ group: 'fn_gpu', value: true }],
      },
      onFail: {
        value: '/bin/new',
        group: 'rack_g03',
        overrides: [{ group: 'fn_gpu', value: '/bin/old --all' }],
      },
      sshUser: {
        value: 'root',
        group: 'rack_g03',
        overrides: [{ group: 'os_rocky9', value: 'admin' }],
      },
    });
    const [gpu, , os, rack] = blocks(card);
    const struck = (block: HTMLElement) =>
      [...block.querySelectorAll('s')].map((s) => s.textContent);
    expect(struck(gpu)).toEqual([
      'ssh_check_fs_usage / 90',
      'drift_check true',
      'on_fail /bin/old --all',
    ]);
    expect(struck(os)).toEqual(['ssh.username admin']);
    expect(struck(rack)).toEqual([]);
    expect(within(gpu).getAllByText('rack_g03 wins')).toHaveLength(3);
    expect(within(os).getByText('rack_g03 wins').closest('li')).toHaveTextContent(
      'ssh.username admin overridden, rack_g03 wins'
    );

    // The command that lost has the look of the other struck values, and its tooltip.
    const lost = within(gpu).getByText('/bin/old --all');
    expect(lost).toHaveClass('line-through');
    expect(lost).not.toHaveClass('underline');
    expect(lost).not.toHaveClass('text-(--color-text-primary)');
    expect(within(rack).getByText('/bin/new')).toHaveClass(
      'underline',
      'text-(--color-text-primary)'
    );
    fireEvent.focus(lost);
    const tooltip = document.getElementById(lost.getAttribute('aria-describedby')!)!;
    expect(tooltip).toHaveClass('opacity-100');
    expect(tooltip).toHaveTextContent('/bin/old --all');
  });

  it('shows no winner and no override on a host without one', () => {
    const { card } = renderCard('c001');
    expect(blocks(card)).toHaveLength(3);
    expect(card.querySelector('s')).toBeNull();
    expect(within(card).queryByText(/ wins$/)).toBeNull();
    expect(within(card).queryByText(/^overrides /)).toBeNull();
  });

  it('draws no list for a group with nothing to show', () => {
    const { config } = supervisionOf('g042');
    const { card } = renderCard('g042', {
      groups: [...config.groups, { name: 'rack_empty', kind: 'custom', hosts: 1 }],
    });
    const last = blocks(card).at(-1)!;
    expect(last).toHaveTextContent(/^5rack_emptyCustom1 host of rack_empty$/);
    expect(within(last).queryByRole('list')).toBeNull();
  });
});
