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
    fireEvent.mouseEnter(block('rack_g03'));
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
});
