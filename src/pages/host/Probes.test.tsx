import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HostDetail } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { Probes } from './Probes';

const source = createSimulatorSource();
const { now } = source.getSnapshot();
const supervisionOf = (name: string) => source.hostDetail(name)!.supervision;

const page = (host: string, supervision: HostDetail['supervision']) => (
  <Probes host={host} supervision={supervision} now={now} />
);

/** The Probes panel of a host of the seeded simulator; c017 fails its Kernel errors check. */
function renderProbes(name: string) {
  render(page(name, supervisionOf(name)));
  return screen.getByRole('region', { name: 'Probes' });
}

const rowsOf = (probes: HTMLElement) => [...probes.querySelectorAll('li')];

/** The labels of the lit rows, in the order shown. */
const lit = (probes: HTMLElement) =>
  rowsOf(probes)
    .filter((li) => li.hasAttribute('data-lit'))
    .map((li) => li.querySelector('.font-medium')!.textContent);

/** The block of a group in the card beside the list. */
const block = (group: string) =>
  within(screen.getByRole('list', { name: 'Groups, in merge order' }))
    .getByText(group)
    .closest('li')!;

describe('Probes', () => {
  it('names a check by its label; its target is the id, then the arguments, in mono', () => {
    const probes = renderProbes('c017');
    expect(within(probes).getByText('Kernel errors')).toBeInTheDocument();
    const target = within(probes).getByText('ssh_check_dmesg_errors crit');
    expect(target.closest('[class*="mono"]')).not.toBeNull();
  });

  it('lists the failed check first', () => {
    const probes = renderProbes('c017');
    const rows = [...probes.querySelectorAll('li')].map((li) => li.textContent ?? '');
    expect(rows.length).toBeGreaterThan(1);
    expect(rows[0]).toContain('Kernel errors');
  });

  it('keeps the order of severity: failed, unknown, passed, each as a pass runs them', () => {
    const supervision = supervisionOf('g042');
    const state: Record<string, boolean | null> = {
      ssh_check_fs_usage: null,
      ssh_check_ib_errors: false,
      ssh_check_disk_smart: false,
    };
    render(
      page('g042', {
        ...supervision,
        probes: supervision.probes.map((p) => ({ ...p, ok: p.id in state ? state[p.id] : true })),
      })
    );
    const probes = screen.getByRole('region', { name: 'Probes' });
    expect(rowsOf(probes).map((li) => li.querySelector('.font-mono')!.textContent)).toEqual([
      'ssh_check_disk_smart',
      'ssh_check_ib_errors',
      'ssh_check_fs_usage / 95',
      'ssh',
      'check_bmc',
      'ssh_check_dmesg_errors crit',
      'ssh_check_gpu_nvidia 85',
      'ssh_check_pcie_aer_errors',
      'ssh_check_services sshd,slurmd,nvidia-persistenced',
      'drift',
    ]);
  });

  it('says how many checks come from how many groups', () => {
    expect(renderProbes('g042')).toHaveTextContent(/, 10 checks from 4 groups/);
  });

  it('a single group reads "from 1 group"', () => {
    const supervision = supervisionOf('g042');
    const { config } = supervision;
    render(
      page('g042', { ...supervision, config: { ...config, groups: config.groups.slice(0, 1) } })
    );
    expect(screen.getByRole('region', { name: 'Probes' })).toHaveTextContent(
      /10 checks from 1 group(?!s)/
    );
  });

  it('lights the right rows when a check fails under the pointer', () => {
    const supervision = supervisionOf('g042');
    const { rerender } = render(page('g042', supervision));
    const probes = screen.getByRole('region', { name: 'Probes' });
    expect(lit(probes)).toEqual([]);
    fireEvent.mouseMove(block('rack_g03'));
    expect(lit(probes)).toEqual(['Filesystem usage']);
    rerender(
      page('g042', {
        ...supervision,
        probes: supervision.probes.map((p) =>
          p.id === 'ssh_check_gpu_nvidia' ? { ...p, ok: false, output: 'too hot' } : p
        ),
      })
    );
    expect(rowsOf(probes)[0]).toHaveTextContent('NVIDIA GPUs');
    expect(lit(probes)).toEqual(['Filesystem usage']);
    fireEvent.mouseLeave(block('rack_g03'));
    expect(lit(probes)).toEqual([]);
  });

  it('lights them on keyboard focus too', () => {
    const probes = renderProbes('g042');
    const name = within(block('rack_g03')).getByText('rack_g03').closest('[tabindex="0"]')!;
    fireEvent.focus(name);
    expect(lit(probes)).toEqual(['Filesystem usage']);
    fireEvent.blur(name);
    expect(lit(probes)).toEqual([]);
  });

  /** The part of a group's block that takes the focus: its name, or its on-fail command. */
  const stop = (group: string, text: string | RegExp = group) =>
    within(block(group)).getByText(text).closest('[tabindex="0"]')!;

  /** The number of the marked group. */
  const marked = () =>
    [...screen.getByRole('list', { name: 'Groups, in merge order' }).children]
      .map((li) => li.firstElementChild!)
      .filter((mark) => mark.classList.contains('bg-brand-500'))
      .map((mark) => mark.textContent);

  const OF_GPU = [
    'Kernel errors',
    'NVIDIA GPUs',
    'InfiniBand errors',
    'Services running',
    'Matches the inventory',
  ];

  it('lights the group last pointed at or focused, rows and mark', () => {
    const probes = renderProbes('g042');
    fireEvent.mouseMove(block('rack_g03'));
    expect([lit(probes), marked()]).toEqual([['Filesystem usage'], ['4']]);
    // The pointer rests there while the keyboard moves to another group.
    fireEvent.focus(stop('fn_gpu'));
    expect([lit(probes), marked()]).toEqual([OF_GPU, ['1']]);
    fireEvent.mouseLeave(block('rack_g03'));
    expect([lit(probes), marked()]).toEqual([OF_GPU, ['1']]);
    fireEvent.mouseMove(block('rack_g03'));
    expect([lit(probes), marked()]).toEqual([['Filesystem usage'], ['4']]);
    // Leaving falls back to the focused group.
    fireEvent.mouseLeave(block('rack_g03'));
    expect([lit(probes), marked()]).toEqual([OF_GPU, ['1']]);
    // And losing the focus, to the group under the pointer.
    fireEvent.mouseMove(block('rack_g03'));
    fireEvent.blur(stop('fn_gpu'));
    expect([lit(probes), marked()]).toEqual([['Filesystem usage'], ['4']]);
  });

  it('leaves the light to the focused group when a scroll brings another under the pointer', () => {
    const probes = renderProbes('g042');
    fireEvent.focus(stop('rack_g03'));
    fireEvent.mouseEnter(block('fn_gpu'));
    expect([lit(probes), marked()]).toEqual([['Filesystem usage'], ['4']]);
  });

  it("keeps the light from a group's name to its on-fail command", () => {
    const probes = renderProbes('g042');
    const name = stop('fn_gpu');
    const command = stop('fn_gpu', /^sudo /);
    fireEvent.focus(name);
    fireEvent.blur(name, { relatedTarget: command });
    fireEvent.focus(command, { relatedTarget: name });
    expect(lit(probes)).toEqual(OF_GPU);
  });

  it('lights a check added while its group is lit', () => {
    const supervision = supervisionOf('g042');
    const { rerender } = render(page('g042', supervision));
    const probes = screen.getByRole('region', { name: 'Probes' });
    fireEvent.mouseMove(block('rack_g03'));
    const { config } = supervision;
    rerender(
      page('g042', {
        ...supervision,
        config: {
          ...config,
          probes: [
            { id: 'check_new', args: { value: '', group: 'rack_g03', overrides: [] } },
            ...config.probes,
          ],
        },
        probes: [
          { id: 'check_new', label: 'check_new', args: '', ok: true, output: '' },
          ...supervision.probes,
        ],
      })
    );
    expect(lit(probes)).toEqual(['check_new', 'Filesystem usage']);
  });

  it('leaves no light when the lit group goes away', () => {
    const supervision = supervisionOf('g042');
    const { rerender } = render(page('g042', supervision));
    const probes = screen.getByRole('region', { name: 'Probes' });
    fireEvent.mouseMove(block('rack_g03'));
    const { config } = supervision;
    rerender(
      page('g042', {
        ...supervision,
        config: { ...config, groups: config.groups.filter((g) => g.name !== 'rack_g03') },
      })
    );
    expect([lit(probes), marked()]).toEqual([[], []]);
  });

  it('counts a single check as one', () => {
    const supervision = supervisionOf('g042');
    render(page('g042', { ...supervision, probes: supervision.probes.slice(0, 1) }));
    expect(screen.getByRole('region', { name: 'Probes' })).toHaveTextContent(
      /, 1 check from 4 groups/
    );
  });
});
