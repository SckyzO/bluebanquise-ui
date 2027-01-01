import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { CAN_ALL } from '../../data/fixtures/can';
import { SERVICES_CHECK, type HostCheck } from '../../data/hostServices';
import type { HostDetail, HostRead, ReadFailure, ReadState } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { servicesWindow, servicesWord } from './fixtures/services';
import { ServicesLine } from './ServicesLine';

function mount(source: DataSource, serviceHosts: string | null = 'mg1', role: Role = 'operator') {
  const overview = { ...DEFAULT_CONFIG.overview, serviceHosts };
  return render(
    <ConfigContext value={{ config: { ...DEFAULT_CONFIG, overview }, warning: null }}>
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
          <MemoryRouter>
            <ServicesLine />
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    </ConfigContext>
  );
}

const ARGS = 'slurmctld,httpd,sshd';
const WELL: HostCheck = { args: ARGS, ok: true, output: '' };
const SLURM_DOWN: HostCheck = {
  args: ARGS,
  ok: false,
  output: [
    "CRITICAL: Service 'slurmctld' is NOT running",
    "OK: Service 'httpd' is running",
    "OK: Service 'sshd' is running",
  ].join('\n'),
};
const FAILURE: ReadFailure = {
  kind: 'down',
  message: 'It does not answer.',
  since: 0,
  count: 2,
  refusedLogin: false,
};
const READ: ReadState = { asOf: 0, failure: null };

/** What is read of a host of the demo, mg1, with the rest of it changed. */
type Change = (from: HostDetail) => HostRead;
const supervisionOf =
  (change: (from: NonNullable<HostDetail['supervision']>) => HostDetail['supervision']): Change =>
  (from) => ({ ...from, supervision: change(from.supervision!) });
/** One whose last pass says this of the services; null for a host that has no such check. */
const checked = (check: HostCheck | null): Change =>
  supervisionOf(({ services: _, ...from }) => ({
    ...from,
    probes: from.probes.filter(({ id }) => check !== null || id !== SERVICES_CHECK),
    ...(check !== null && { services: check }),
  }));
const unread =
  (supervision: ReadState): Change =>
  (from) => ({ ...from, supervision: null, reads: { ...from.reads, supervision } });

/** The demo with these hosts, and what is asked of it. */
function withHosts(hosts: Record<string, Change>) {
  const source = createSimulatorSource();
  const leave = vi.fn();
  return {
    ...source,
    leave,
    watchHosts: vi.fn((..._: Parameters<DataSource['watchHosts']>) => leave),
    hostDetail: vi.fn((name: string): HostRead => {
      const mg1 = source.hostDetail('mg1');
      const change = hosts[name];
      return change === undefined || mg1?.status !== 'ready' ? null : change(mg1);
    }),
  };
}

const list = () =>
  within(servicesWindow()).queryByRole('list', { name: /^On .+, by Supervision$/ });
const title = () => within(servicesWindow()).getByText(/^On .+, by Supervision$/).textContent;
const items = () => within(list()!).getAllByRole('listitem');
const texts = () => items().map((item) => item.textContent);
const ink = (item: HTMLElement) => item.querySelector('svg')!.getAttribute('class')!;

describe('the services of the hosts that the site names', () => {
  it('are those that Supervision checks on the management node of the demo', () => {
    mount(createSimulatorSource(), DEFAULT_CONFIG.overview.serviceHosts);
    expect(title()).toBe('On mg1, by Supervision');
    expect(texts()).toEqual(['sshd runs', 'httpd runs', 'slurmctld runs']);
    for (const item of items()) expect(ink(item)).toContain('text-green');
  });

  it('are each said once for several hosts', () => {
    mount(withHosts({ mg1: checked(WELL), mg2: checked(WELL) }), 'mg[1-2]');
    expect(title()).toBe('On mg1, mg2, by Supervision');
    expect(texts()).toEqual(['slurmctld runs', 'httpd runs', 'sshd runs']);
  });

  it('are red with the name of the host where one is down', () => {
    mount(withHosts({ mg1: checked(SLURM_DOWN), mg2: checked(WELL) }), 'mg[1-2]');
    expect(texts()).toEqual(['slurmctld down on mg1', 'httpd runs', 'sshd runs']);
    expect(ink(items()[0]!)).toContain('text-red');
    expect(ink(items()[1]!)).toContain('text-green');
  });

  it('are not known, in gray, when the check says nothing of them', () => {
    const skipped = { args: ARGS, ok: false, output: 'SSH connection to the host failed' };
    mount(withHosts({ mg1: checked(skipped) }));
    expect(texts()).toEqual(['slurmctld not known', 'httpd not known', 'sshd not known']);
    for (const item of items()) expect(ink(item)).toContain('text-(--color-text-muted)');
  });

  it('are not known once Supervision does not answer any more, whatever it said', () => {
    const silent: Change = (from) => {
      const read = checked(WELL)(from) as HostDetail;
      return { ...read, reads: { ...read.reads, supervision: { asOf: 0, failure: FAILURE } } };
    };
    mount(withHosts({ mg1: silent }));
    expect(texts()).toEqual(['slurmctld not known', 'httpd not known', 'sshd not known']);
  });

  const MINUTE = 60_000;
  const UNKNOWN = ['slurmctld not known', 'httpd not known', 'sshd not known'];
  /** A host well at its last pass, so many minutes ago. */
  const probed =
    (ago: number, maintenance: number | null = null): Change =>
    (from) => {
      const { now } = createSimulatorSource().getSnapshot();
      const since = maintenance === null ? null : now - maintenance * MINUTE;
      const read = checked(WELL)(from) as HostDetail;
      return supervisionOf((supervision) => ({
        ...supervision,
        lastProbe: now - ago * MINUTE,
        maintenance: since === null ? null : { since, by: 'akim', reason: 'disk' },
      }))(read);
    };

  it('are not known on a host that Supervision has not probed for long', () => {
    mount(withHosts({ mg1: probed(24 * 60) }));
    expect(servicesWord()).toHaveTextContent('6 services OK');
    expect(texts()).toEqual(UNKNOWN);
  });

  it('are not known in a maintenance, where no pass runs, until somebody runs one', () => {
    const { unmount } = mount(withHosts({ mg1: probed(5, 2) }));
    expect(texts()).toEqual(UNKNOWN);
    unmount();
    mount(withHosts({ mg1: probed(2, 5) }));
    expect(texts()).toEqual(['slurmctld runs', 'httpd runs', 'sshd runs']);
  });

  it('are not known when the last pass did not run the check', () => {
    const notRun = supervisionOf(({ services: _, ...from }) => from);
    mount(withHosts({ mg1: notRun }));
    expect(texts()).toEqual(['sshd not known', 'httpd not known', 'slurmctld not known']);
  });

  it('are not known while the data of Supervision is old', () => {
    const source = withHosts({ mg1: checked(WELL) });
    const from = source.getSnapshot();
    const supervision = { ...from.sources.supervision, asOf: from.now - 24 * 3_600_000 };
    const old = { ...from, sources: { ...from.sources, supervision } };
    mount({ ...source, getSnapshot: () => old });
    expect(servicesWord()).toHaveTextContent('5 of 6 services OK');
    expect(texts()).toEqual(['slurmctld not known', 'httpd not known', 'sshd not known']);
  });
});

describe('a host that gives no services', () => {
  const says = (text: string) => within(servicesWindow()).getByText(text);

  it('is named when Supervision has no such check there, or does not know it', () => {
    const notWatched = unread(READ);
    mount(withHosts({ mg1: checked(WELL), mg2: checked(null), mg3: notWatched }), 'mg[1-4]');
    expect(title()).toBe('On mg1, by Supervision');
    expect(texts()).toHaveLength(3);
    expect(says('No check of the services on mg2, mg3, mg4')).toBeVisible();
  });

  it('has no list when it is alone', () => {
    mount(withHosts({ mg1: checked(null) }));
    expect(says('No check of the services on mg1')).toBeVisible();
    expect(list()).toBeNull();
  });

  it('has no list when its check names no service', () => {
    mount(withHosts({ mg1: checked({ ...WELL, args: '' }) }));
    expect(says('No check of the services on mg1')).toBeVisible();
    expect(list()).toBeNull();
  });

  it('is being read until Supervision has answered, or failed', () => {
    const { unmount } = mount(withHosts({ mg1: unread({ asOf: null, failure: null }) }));
    expect(says('Reading the services of mg1')).toBeVisible();
    unmount();
    const loading = mount(withHosts({ mg1: () => ({ status: 'loading' }) }));
    expect(says('Reading the services of mg1')).toBeVisible();
    loading.unmount();
    mount(withHosts({ mg1: unread({ asOf: null, failure: FAILURE }) }));
    expect(says('The services of mg1 are not known')).toBeVisible();
  });

  it.each([
    ['Supervision', { supervisionSummary: { asOf: null, failure: FAILURE } }],
    ['the host list', { inventory: { asOf: null, failure: FAILURE } }],
  ])('is not awaited while %s does not answer', (_, reads) => {
    // Nothing is asked of a host then, so no read of its own fails.
    const source = withHosts({ mg1: unread({ asOf: null, failure: null }) });
    const from = source.getSnapshot();
    const down = { ...from, reads: { ...from.reads, ...reads } };
    mount({ ...source, getSnapshot: () => down });
    expect(says('The services of mg1 are not known')).toBeVisible();
  });

  it('is not known when it was never probed', () => {
    mount(
      withHosts({
        mg1: supervisionOf(({ services: _, ...from }) => ({
          ...from,
          lastProbe: null,
          config: null,
          probes: [],
        })),
      })
    );
    expect(says('The services of mg1 are not known')).toBeVisible();
  });
});

describe('what is asked for the services of the hosts', () => {
  it('is nothing before the window opens, nor once it is closed', () => {
    const source = withHosts({ mg1: checked(WELL), mg2: checked(WELL) });
    mount(source, 'mg[1-2]');
    expect(source.watchHosts).not.toHaveBeenCalled();
    servicesWindow();
    expect(source.watchHosts.mock.calls).toEqual([[['mg1', 'mg2'], 'services']]);
    // Another snapshot asks for nothing again.
    act(() => source.director.stopPrometheus(true));
    expect(source.watchHosts).toHaveBeenCalledTimes(1);
    expect(source.leave).not.toHaveBeenCalled();
    fireEvent.click(servicesWord());
    expect(screen.queryByRole('dialog', { name: 'Services' })).toBeNull();
    expect(source.leave).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a viewer', 'mg1', 'viewer'],
    ['a site that names no host', null, 'operator'],
  ] as const)('is nothing for %s, whose window has no such line', (_, hosts, role) => {
    const source = withHosts({ mg1: checked(WELL) });
    mount(source, hosts, role);
    expect(servicesWindow()).not.toHaveTextContent(/by Supervision|services (on|of) mg1/);
    expect(source.watchHosts).not.toHaveBeenCalled();
    expect(source.hostDetail).not.toHaveBeenCalled();
  });
});
