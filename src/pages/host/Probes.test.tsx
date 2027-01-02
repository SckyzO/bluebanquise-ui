import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { openProbePanel } from '../../components/probes/fixtures/openPanel';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { HostDetail, ProbeResult, ReadState } from '../../data/model';
import { NODE_TEMPERATURE } from '../../data/promql';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { Probes } from './Probes';

const source = createSimulatorSource();
const { now } = source.getSnapshot();
const detailOf = (name: string) => wholeDetail(source.hostDetail(name));
const supervisionOf = (name: string) => detailOf(name).supervision;

const page = (
  name: string,
  supervision: HostDetail['supervision'],
  read: ReadState = { asOf: 1, failure: null },
  role: Role = 'operator'
) => (
  <DataSourceProvider source={source}>
    <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_NOTHING, null)}>
      <Probes host={detailOf(name).host} supervision={supervision} read={read} now={now} />
    </RoleContext>
  </DataSourceProvider>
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
    .filter((li) => within(li).queryByText('Highlighted') !== null)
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

  it('shows the checks alone when the site does not give the configuration', () => {
    render(page('c017', { ...supervisionOf('c017'), config: null }));
    const probes = screen.getByRole('region', { name: 'Probes' });
    expect(within(probes).getByText('Kernel errors')).toBeInTheDocument();
    expect(probes).toHaveTextContent(/\d+ checks/);
    expect(probes).not.toHaveTextContent(/from \d+ group/);
    expect(screen.queryByRole('region', { name: 'Where the probes come from' })).toBeNull();
    // Nor an empty column in its place.
    expect(probes.parentElement!.className).not.toMatch(/34rem/);
  });

  it('says "Never probed", and not an empty list, for a host with no pass and no configuration', () => {
    const never = { config: null, lastProbe: null, latched: false, probes: [], maintenance: null };
    render(page('c017', never));
    const probes = screen.getByRole('region', { name: 'Probes' });
    expect(probes).toHaveTextContent('The loop has not reached this host yet.');
    expect(probes).not.toHaveTextContent('Probe now');
  });

  it('does not say "All passed" of a check that the last pass did not run', () => {
    const supervision = supervisionOf('c001');
    const [first, ...rest] = supervision.probes;
    const { rerender } = render(page('c001', supervision));
    expect(screen.getByText('All passed')).toBeInTheDocument();
    rerender(page('c001', { ...supervision, probes: [{ ...first!, ok: null }, ...rest] }));
    expect(screen.queryByText('All passed')).toBeNull();
  });

  it('keeps the last pass of a read that fails since, and says so', () => {
    const failure = {
      kind: 'down',
      message: 'Supervision does not answer.',
      since: 2,
      count: 2,
      refusedLogin: false,
    } as const;
    render(page('c017', supervisionOf('c017'), { asOf: 1, failure }));
    expect(screen.getByText('Could not refresh: Supervision does not answer.')).toBeVisible();
    expect(screen.getByText('Kernel errors')).toBeInTheDocument();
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
      `check_prometheus@node_temperature '${NODE_TEMPERATURE}' above 95`,
      'ssh_check_dmesg_errors crit',
      'ssh_check_gpu_nvidia 85',
      'ssh_check_pcie_aer_errors',
      'ssh_check_services sshd,slurmd,nvidia-persistenced',
      'drift',
    ]);
  });

  describe('with a probe that was not checked', () => {
    const SILENT = 'Prometheus did not answer (http://mg1:9090, timeout after 10 s)';
    const bent = (changes: Record<string, Partial<ProbeResult>>) => {
      const supervision = supervisionOf('g042');
      const probes = supervision.probes.map((p) => ({ ...p, ok: true, ...changes[p.id] }));
      render(page('g042', { ...supervision, probes }));
      return screen.getByRole('region', { name: 'Probes' });
    };
    const skipped = { ok: null, notChecked: true, output: `Checking the query\n${SILENT}` };

    it('lists it after the failed ones and before those not run, each in its own words', () => {
      const rows = rowsOf(
        bent({
          ssh: { ok: null },
          check_bmc: skipped,
          drift: { ok: false, output: 'kernel differs' },
        })
      );
      const names = rows.map((li) => li.querySelector('.font-medium')!.textContent);
      expect(names.slice(0, 4)).toEqual([
        'Matches the inventory',
        'BMC answers',
        'SSH reachable',
        'Node temperature',
      ]);
      // The words of the others are Cosmos's.
      for (const [i, word] of ['Critical', 'Not checked', 'Unknown', 'OK'].entries()) {
        expect(within(rows[i]!).getByText(word)).toBeInTheDocument();
      }
      expect(rows[2]).toHaveTextContent('not run yet');
      expect(screen.queryByText('Warning')).toBeNull();
    });

    it('says why, and gives all that the probe wrote', () => {
      const [row] = rowsOf(bent({ check_bmc: { ...skipped, output: `${SILENT}\nhttp 503` } }));
      expect(within(row!).getByText(SILENT)).toBeInTheDocument();
      fireEvent.click(within(row!).getByRole('button', { name: 'BMC answers' }));
      expect(row).toHaveTextContent('http 503');
    });

    it('says what it found when it was last checked', () => {
      const at = supervisionOf('g042').lastProbe! - 12 * 60_000;
      const textWith = (lastChecked: ProbeResult['lastChecked']) => {
        const [row] = rowsOf(bent({ check_bmc: { ...skipped, lastChecked } }));
        const text = row!.textContent;
        cleanup();
        return text;
      };
      expect(textWith({ ok: false, at })).toMatch(
        /timeout after 10 s\)\. Failed when last checked, (\d+ \w{3} )?\d\d:\d\d/
      );
      expect(textWith({ ok: true, at })).toMatch(
        /timeout after 10 s\)\. Passed when last checked, (\d+ \w{3} )?\d\d:\d\d/
      );
      expect(textWith({ ok: false, at: null })).toMatch(/\. Failed when last checked(?!,)/);
      expect(textWith(undefined)).not.toMatch(/when last checked/);
    });

    it('counts it in the header, beside the failed ones, and never says "All passed"', () => {
      const probes = bent({ check_bmc: skipped, drift: { ok: false, output: 'x' } });
      const failed = within(probes).getByText('1 failed');
      const notChecked = within(probes).getByText('1 not checked');
      expect(failed.compareDocumentPosition(notChecked)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      // One line of badges, with the button under it on a phone.
      expect(notChecked.closest('.max-sm\\:flex-col > div')).toContainElement(failed);
      expect(notChecked.closest('.max-sm\\:flex-col > div')).not.toContainElement(
        within(probes).getByRole('button', { name: 'Test a probe…' })
      );
    });

    it('has its badge alone when none failed', () => {
      const probes = bent({ check_bmc: skipped, ssh: skipped });
      expect(within(probes).getByText('2 not checked')).toBeInTheDocument();
      expect(within(probes).queryByText('All passed')).toBeNull();
      expect(within(probes).queryByText(/failed/)).toBeNull();
    });
  });

  it('says how many checks come from how many groups', () => {
    expect(renderProbes('g042')).toHaveTextContent(/, 11 checks from 4 groups/);
  });

  it('a single group reads "from 1 group"', () => {
    const supervision = supervisionOf('g042');
    const { config } = supervision;
    render(
      page('g042', { ...supervision, config: { ...config, groups: config.groups.slice(0, 1) } })
    );
    expect(screen.getByRole('region', { name: 'Probes' })).toHaveTextContent(
      /11 checks from 1 group(?!s)/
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
    const link = within(block('rack_g03')).getByRole('link', { name: '16 hosts of rack_g03' });
    fireEvent.focus(link);
    expect(lit(probes)).toEqual(['Filesystem usage']);
    fireEvent.blur(link);
    expect(lit(probes)).toEqual([]);
  });

  /** The link of a group's block to its hosts, the part that takes the focus. */
  const stop = (group: string) => within(block(group)).getByRole('link');

  /** The number of the marked group. */
  const marked = () =>
    [...screen.getByRole('list', { name: 'Groups, in merge order' }).children]
      .map((li) => li.firstElementChild!)
      .filter((mark) => mark.classList.contains('bg-brand-500'))
      .map((mark) => mark.textContent);

  const OF_GPU = [
    'Node temperature',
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

  it("keeps the light from a group's link to its on-fail command", () => {
    const probes = renderProbes('g042');
    const link = stop('fn_gpu');
    const command = within(block('fn_gpu'))
      .getByText(/^sudo /)
      .closest('[tabindex="0"]')!;
    fireEvent.focus(link);
    fireEvent.blur(link, { relatedTarget: command });
    fireEvent.focus(command, { relatedTarget: link });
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
          {
            id: 'check_new',
            label: 'check_new',
            args: '',
            ok: true,
            notChecked: false,
            output: '',
          },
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

  it('opens the panel that tests one on this host, beside what its probes say', async () => {
    const probes = renderProbes('c017');
    expect(within(probes).getByText('1 failed')).toBeInTheDocument();
    await act(async () => {});
    const panel = await openProbePanel('Test a probe…', 'Test a probe on c017');
    expect(panel.getByRole('combobox', { name: 'Probe' })).toHaveValue(
      'Kernel errors ssh_check_dmesg_errors'
    );
  });

  it('has no button for a viewer', () => {
    render(page('c017', supervisionOf('c017'), undefined, 'viewer'));
    expect(screen.getByText('1 failed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /a probe$/ })).toBeNull();
  });
});
