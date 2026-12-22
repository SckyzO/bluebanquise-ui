import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProbeConfig } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { ProbeSources } from './ProbeSources';

const supervisionOf = (name: string) => createSimulatorSource().hostDetail(name)!.supervision;

function renderCard(name: string, change: Partial<ProbeConfig> = {}) {
  const { config, probes } = supervisionOf(name);
  const onLight = vi.fn();
  render(
    <ProbeSources
      host={name}
      config={{ ...config, ...change }}
      checks={probes.length}
      onLight={onLight}
    />
  );
  return { card: screen.getByRole('region', { name: 'Where the probes come from' }), onLight };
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
    expect(gpu).toHaveTextContent(/^1fn_gpuFunction64 hosts/);
    expect(hw).toHaveTextContent(/^2hw_dell_xe8640Hardware64 hosts/);
    expect(os).toHaveTextContent(/^3os_rocky9OS488 hosts/);
    expect(rack).toHaveTextContent(/^4rack_g03Custom16 hosts/);
  });

  it('says which value wins and which it overrides', () => {
    const { card } = renderCard('g042');
    const [gpu, , , rack] = blocks(card);
    expect(within(gpu).getByText('rack_g03 wins')).toBeInTheDocument();
    expect(within(rack).getByText('overrides fn_gpu')).toBeInTheDocument();
    expect(within(card).getAllByText('on the management host')).toHaveLength(1);
  });

  it('says overridden to a screen reader', () => {
    const { card } = renderCard('g042');
    const line = within(card).getByText('rack_g03 wins').closest('li');
    expect(line).toHaveTextContent('ssh_check_fs_usage / 90 overridden, rack_g03 wins');
    expect(line!.querySelector('s')).toHaveTextContent('ssh_check_fs_usage / 90');
  });

  it('sums up the result, each setting with its group', () => {
    const { card } = renderCard('g042');
    expect(result(card, 'Result')).toHaveTextContent(/^10 checks$/);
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
    const tooltip = document.getElementById(command.getAttribute('aria-describedby')!)!;
    expect(tooltip).toHaveTextContent(value);
    expect(tooltip).toHaveClass('opacity-0');
    fireEvent.focus(command);
    expect(tooltip).toHaveClass('opacity-100');
  });

  it('lights the checks of the group under the pointer, then those of the focused one', () => {
    const { card, onLight } = renderCard('g042');
    const [gpu, , , rack] = blocks(card);
    fireEvent.focus(within(gpu).getByText('fn_gpu').closest('[tabindex]')!);
    expect(onLight).toHaveBeenLastCalledWith(expect.arrayContaining(['drift']));
    fireEvent.mouseEnter(rack);
    expect(onLight).toHaveBeenLastCalledWith(['ssh_check_fs_usage']);
    fireEvent.mouseLeave(rack);
    expect(onLight).toHaveBeenLastCalledWith(expect.arrayContaining(['drift']));
    fireEvent.blur(within(gpu).getByText('fn_gpu').closest('[tabindex]')!);
    expect(onLight).toHaveBeenLastCalledWith([]);
  });
});
