import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HostDetail, ProbeResult } from '../../data/model';
import { Drift } from './Drift';

const supervision = (drift?: Partial<ProbeResult>): NonNullable<HostDetail['supervision']> => ({
  lastProbe: 1,
  maintenance: null,
  config: {
    groups: [],
    probes: [],
    gate: true,
    driftCheck: { value: true, group: 'fn_compute', overrides: [] },
    onFail: null,
    sshUser: { value: 'bluebanquise', group: null, overrides: [] },
  },
  probes:
    drift === undefined
      ? []
      : [{ id: 'drift', label: 'Matches the inventory', args: '', ok: true, output: '', ...drift }],
});

describe('Drift', () => {
  it('says the check passed, without inventing values', () => {
    render(<Drift supervision={supervision({ ok: true })} />);
    expect(
      screen.getByText(/Drift check passed: the host matches the inventory/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lists the findings of a failed check, one per line, as differences', () => {
    render(
      <Drift supervision={supervision({ ok: false, output: 'kernel differs\nGPU 3 missing\n' })} />
    );
    expect(screen.getByText('kernel differs')).toBeInTheDocument();
    expect(screen.getByText('GPU 3 missing')).toBeInTheDocument();
    expect(screen.getAllByText('Differs')).toHaveLength(2);
  });

  it('does not draw a blank row for a failed check with no output', () => {
    render(<Drift supervision={supervision({ ok: false, output: '' })} />);
    expect(screen.getByText('The drift check failed and printed nothing.')).toBeInTheDocument();
    expect(screen.getAllByText('Differs')).toHaveLength(1);
  });

  it('does not say that the check is off when nothing gives the checks of a host never probed', () => {
    const { unmount } = render(
      <Drift supervision={{ ...supervision(), config: null, lastProbe: null }} />
    );
    expect(screen.getByText('No drift result yet')).toBeInTheDocument();
    unmount();
    // A pass that ran none says so.
    render(<Drift supervision={{ ...supervision(), config: null }} />);
    expect(screen.getByText('Drift check is not enabled')).toBeInTheDocument();
  });

  it('says so when the host was never probed or its group has no drift check', () => {
    const { unmount } = render(<Drift supervision={supervision({ ok: null })} />);
    expect(screen.getByText('No drift result yet')).toBeInTheDocument();
    unmount();
    render(<Drift supervision={supervision()} />);
    expect(screen.getByText('Drift check is not enabled')).toBeInTheDocument();
  });
});
