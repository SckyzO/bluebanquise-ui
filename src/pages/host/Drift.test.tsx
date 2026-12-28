import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hostFixture } from '../../data/fixtures/hosts';
import type { HostDetail, ProbeResult, ReadState } from '../../data/model';
import { setWindowWidth } from '../../test-window';
import { Drift } from './Drift';

const supervision = (drift?: Partial<ProbeResult>): NonNullable<HostDetail['supervision']> => ({
  lastProbe: 1,
  latched: false,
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
      : [
          {
            id: 'drift',
            label: 'Matches the inventory',
            args: '',
            ok: true,
            notChecked: false,
            output: '',
            ...drift,
          },
        ],
});

const READ: ReadState = { asOf: 1, failure: null };
const HOST = hostFixture('c017').detail.host;

describe('Drift', () => {
  it('says the check passed, without inventing values', () => {
    render(<Drift host={HOST} read={READ} supervision={supervision({ ok: true })} />);
    expect(
      screen.getByText(/Drift check passed: the host matches the inventory/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lists the findings of a failed check, one per line, as differences', () => {
    render(
      <Drift
        host={HOST}
        read={READ}
        supervision={supervision({ ok: false, output: 'kernel differs\nGPU 3 missing\n' })}
      />
    );
    expect(screen.getByText('kernel differs')).toBeInTheDocument();
    expect(screen.getByText('GPU 3 missing')).toBeInTheDocument();
    expect(screen.getAllByText('Differs')).toHaveLength(2);
  });

  it('gives a finding one line on a phone, cut before its status', () => {
    setWindowWidth(390);
    const output = 'kernel: 6.12.0 on the host, 6.14.2 in the inventory';
    render(<Drift host={HOST} read={READ} supervision={supervision({ ok: false, output })} />);
    const card = within(screen.getByRole('list')).getByRole('listitem');
    const finding = within(card).getByTitle(output);
    expect(finding).toHaveClass('truncate');
    // The status is beside it, and there is no second line.
    expect(finding.nextElementSibling).toHaveTextContent(/^Differs$/);
    expect(card).toHaveTextContent(new RegExp(`^${output.replaceAll('.', '\\.')}\\s*Differs$`));
  });

  it.each([
    [
      'Skipped: SSH connection to the host failed',
      'Drift check did not runSSH connection to the host failed',
    ],
    [
      'Could not parse gathered data: incomplete',
      'Drift check could not compareCould not parse gathered data: incomplete',
    ],
    ['', 'Drift check could not compareIt failed and printed nothing.'],
  ])('says that nothing was compared, and why: "%s"', (output, text) => {
    const drift = supervision({ ok: false, output, notCompared: true });
    render(<Drift host={HOST} read={READ} supervision={drift} />);
    expect(screen.getByRole('region', { name: 'Drift' })).toHaveTextContent(text);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Differs')).toBeNull();
  });

  it('does not say that the check is off when nothing gives the checks of a host never probed', () => {
    const { unmount } = render(
      <Drift
        host={HOST}
        read={READ}
        supervision={{ ...supervision(), config: null, lastProbe: null }}
      />
    );
    expect(screen.getByText('No drift result yet')).toBeInTheDocument();
    unmount();
    // A pass that ran none says so.
    render(<Drift host={HOST} read={READ} supervision={{ ...supervision(), config: null }} />);
    expect(screen.getByText('Drift check is not enabled')).toBeInTheDocument();
  });

  it('says why Supervision gives nothing of the host, and not that it has no check', () => {
    render(<Drift host={HOST} read={{ asOf: null, failure: null }} supervision={null} />);
    expect(screen.getByRole('region', { name: 'Drift' })).toHaveTextContent(
      'No data yet from Supervision'
    );
  });

  it('does not call never probed a host whose last pass ran no drift check', () => {
    const { unmount } = render(
      <Drift
        host={HOST}
        read={READ}
        supervision={{ ...supervision({ ok: null }), lastProbe: null }}
      />
    );
    expect(screen.getByText('The host was never probed.')).toBeInTheDocument();
    unmount();
    render(<Drift host={HOST} read={READ} supervision={supervision({ ok: null })} />);
    expect(screen.getByText('No drift result yet')).toBeInTheDocument();
    expect(screen.queryByText('The host was never probed.')).toBeNull();
  });

  it('says so when the host was never probed or its group has no drift check', () => {
    const { unmount } = render(
      <Drift host={HOST} read={READ} supervision={supervision({ ok: null })} />
    );
    expect(screen.getByText('No drift result yet')).toBeInTheDocument();
    unmount();
    render(<Drift host={HOST} read={READ} supervision={supervision()} />);
    expect(screen.getByText('Drift check is not enabled')).toBeInTheDocument();
  });
});
