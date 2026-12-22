import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createSimulatorSource } from '../../sim';
import { Probes } from './Probes';

/** The Probes panel of a host of the seeded simulator; c017 fails its Kernel errors check. */
function renderProbes(name: string) {
  const source = createSimulatorSource();
  const detail = source.hostDetail(name)!;
  render(
    <Probes
      supervision={detail.supervision}
      group={detail.inventory.group}
      now={source.getSnapshot().now}
    />
  );
  return screen.getByRole('region', { name: 'Probes' });
}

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
});
