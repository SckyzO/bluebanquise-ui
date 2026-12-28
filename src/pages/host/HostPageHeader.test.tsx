import { Badge, toast, type BadgeProps } from '@sckyzo/cosmos-react';
import {
  cleanup,
  act as reactAct,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useCallback, useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import { BatchRunner } from '../../components/actions/BatchRunner';
import { formatWhen, useTimeZone } from '../../app/time';
import { ConfigContext, DEFAULT_CONFIG, LIVE_DEFAULTS, useConfig, type Config } from '../../config';
import { verdictOf } from '../../data/verdict';
import type { InventoryHost, Snapshot, SlurmJob } from '../../data/model';
import { DataSourceProvider, useHostDetail, useSnapshot, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import type { Director } from '../../sim/director';
import { createWorld, type World } from '../../sim/world';
import { createJobsOn } from './jobsOn';
import { HostActionDialogs, type DialogRequest } from './HostActionDialogs';
import { hostFixture, wholeDetail } from '../../data/fixtures/hosts';
import { HostPageHeader } from './HostPageHeader';
import { productionOf, type HostInput } from './production';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const selectSources = (s: Snapshot) => s.sources;
const selectReads = (s: Snapshot) => s.reads;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectNow = (s: Snapshot) => s.now;

const stale = (world: World, pack: 'slurm' | 'operation') => {
  world.packs[pack].asOf = world.now - 4 * world.packs[pack].refresh * 1000;
};

/** The header and the page's one dialog, as the page wires them, with no reason prefilled. */
function Page({ name }: { name: string }) {
  const detail = wholeDetail(useHostDetail(name));
  const sources = useSnapshot(selectSources);
  const reads = useSnapshot(selectReads);
  const all = useSnapshot(selectAlerts);
  const own = all.filter((a) => a.host === name);
  const now = useSnapshot(selectNow);
  const jobsOn = useMemo(() => createJobsOn(), []);
  const jobs = useSnapshot(
    useCallback((s: Snapshot) => jobsOn(s.jobs.running, name), [jobsOn, name])
  );
  const { hosts } = useConfig();
  const timeZone = useTimeZone();
  const input = { detail, sources, reads, alerts: own, events: [], now };
  const verdict = verdictOf(input, jobs, hosts.verdictColor, (t) => formatWhen(t, now, timeZone));
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const onClose = useCallback(() => setRequest(null), []);
  return (
    <>
      <HostPageHeader
        input={input}
        verdict={verdict}
        paused={false}
        onPaused={() => {}}
        onOpen={() => setRequest({ kind: 'takeOver' })}
        onAction={(item, returnFocus) => setRequest({ kind: 'item', item, returnFocus })}
      />
      <HostActionDialogs
        detail={detail}
        steps={[]}
        production={productionOf({ detail, sources }).state}
        record={null}
        request={request}
        prefill=""
        onClose={onClose}
        onRun={() => {}}
      />
    </>
  );
}

// With a Director, the page is the demo's.
function mount(
  name: string,
  {
    role = 'operator',
    source = createSimulatorSource(),
    config = DEFAULT_CONFIG,
    director,
    url = '/',
  }: {
    role?: Role;
    source?: DataSource;
    config?: Config;
    director?: Director;
    url?: string;
  } = {}
) {
  const Harness = () => {
    const [r, setR] = useState<Role>(role);
    return (
      <RoleContext value={roleValue({ user: 'jdoe', role: r }, source.can, setR)}>
        <button onClick={() => setR('viewer')}>Become viewer</button>
        <button onClick={() => setR('operator')}>Become operator</button>
        <button onClick={() => setR('admin')}>Become admin</button>
        <BatchRunner>
          <Page name={name} />
        </BatchRunner>
      </RoleContext>
    );
  };
  const page = (
    <ConfigContext value={{ config, warning: null }}>
      <DataSourceProvider source={source}>
        <MemoryRouter initialEntries={[url]}>
          <Harness />
        </MemoryRouter>
      </DataSourceProvider>
    </ConfigContext>
  );
  render(director ? <DirectorProvider director={director}>{page}</DirectorProvider> : page);
  return source;
}

/**
 * The header alone on a fixture's data: a pack that never answered cannot be had from the world.
 * The snapshot tells the fixture's time of each pack's data, as the page reads it for the menus.
 */
function mountInput(input: HostInput, jobs: SlurmJob[] = []) {
  const verdict = verdictOf(input, jobs, DEFAULT_CONFIG.hosts.verdictColor, (t) =>
    formatWhen(t, input.now, undefined)
  );
  const real = createSimulatorSource();
  const snapshot = { ...real.getSnapshot(), sources: input.sources };
  render(
    <DataSourceProvider source={{ ...real, getSnapshot: () => snapshot }}>
      <MemoryRouter>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <BatchRunner>
            <HostPageHeader
              input={input}
              verdict={verdict}
              paused={false}
              onPaused={() => {}}
              onOpen={() => {}}
              onAction={() => {}}
            />
          </BatchRunner>
        </RoleContext>
      </MemoryRouter>
    </DataSourceProvider>
  );
}

/** Cosmos's Badge holds its text in a `bdi` and draws its intent as classes on the badge. */
const verdictBadge = (text: string) => screen.getByText(text).parentElement!;
/** The classes Cosmos draws the header's badge with in `intent`: its tone, by no color's name. */
function badgeLook(intent: BadgeProps['intent']) {
  const { container, unmount } = render(
    <Badge intent={intent} size="lg">
      Look
    </Badge>
  );
  const look = (container.firstElementChild as HTMLElement).className;
  unmount();
  return look;
}
const follows = (a: Element, b: Element) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

const openActions = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
  return within(screen.getByRole('menu', { name: 'Host actions' }));
};
const openPower = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Power' }));
  return within(screen.getByRole('menu', { name: 'Power actions' }));
};
describe('HostPageHeader', () => {
  // A Cosmos Tooltip describes its trigger, shown or not.
  it('shows the h1, the meta and the three controls, each with its tooltip', () => {
    mount('c001');
    expect(screen.getByRole('heading', { level: 1, name: 'c001' })).toBeInTheDocument();
    expect(screen.getByText(/rack /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Probe now' })).toHaveAccessibleDescription(
      "Runs this host's probes now, outside the regular loop."
    );
    expect(screen.getByRole('button', { name: 'Power' })).toHaveAccessibleDescription(
      'Operation runs bluebanquise-power through the BMC. Off and reset kill the running jobs.'
    );
    expect(screen.getByRole('button', { name: 'Actions' })).toHaveAccessibleDescription(
      'Alertmanager, Supervision, Slurm and inventory actions on this host.'
    );
  });

  it('adds the count to the Actions tooltip when something is to handle', () => {
    mount('c017');
    expect(
      screen.getByRole('button', { name: 'Actions, 2 to handle' })
    ).toHaveAccessibleDescription(
      'Alertmanager, Supervision, Slurm and inventory actions on this host. 2 to handle: their items carry a dot.'
    );
  });

  it('leaves out of its description what the inventory does not say', () => {
    const fixture = hostFixture('c017');
    const describe = (over: Partial<InventoryHost>) => {
      const inventory = { ...fixture.detail.inventory, ...over };
      mountInput({ ...fixture, detail: { ...fixture.detail, inventory } });
      const text = screen.getByText(/^fn_compute/).textContent;
      cleanup();
      return text;
    };
    expect(describe({ rack: null })).toBe('fn_compute · os_rocky9 · 10.10.4.17');
    expect(describe({ os: null, ip: null })).toBe('fn_compute · rack r01');
    expect(describe({ rack: null, os: null, ip: null })).toBe('fn_compute');
  });

  it('is the page header every page has: the name, the inventory, then the verdict, why, the claim and Open in', () => {
    // The world held at its start: its last probe of c017 stays 15 min 47 s old.
    vi.useFakeTimers({ toFake: ['Date'] });
    mount('c017');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
    expect(screen.getByText('fn_compute · os_rocky9 · rack r01 · 10.10.4.17')).toBeInTheDocument();
    const badge = verdictBadge('Out of production: 2 to fix');
    const why = screen.getByText('Kernel errors (dmesg) failed 15 min ago; drained by supervision');
    const claim = screen.getByText(/^mlefevre is on it since/);
    const grafana = screen.getByRole('button', { name: 'Open in Grafana' });
    expect(follows(badge, why)).toBe(true);
    expect(follows(why, claim)).toBe(true);
    expect(follows(claim, grafana)).toBe(true);
  });

  it('has no breadcrumb and no verdict tile', () => {
    mount('c017');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByTestId('verdict-tile')).toBeNull();
  });

  it('reads In production with No job running on c001, and the running job with one', () => {
    mount('c001');
    expect(screen.getByText('In production')).toBeInTheDocument();
    expect(screen.getByText('No job running')).toBeInTheDocument();
    cleanup();
    const job: SlurmJob = {
      id: 1,
      name: 'wrf',
      user: 'alice',
      account: 'ops',
      partition: 'cpu',
      nodes: 'c001',
      cpus: 8,
      start: Date.now() - 3_600_000,
      submit: Date.now() - 7_200_000,
      reason: 'None',
    };
    mountInput(hostFixture('c001'), [job]);
    expect(screen.getByText(/^Running 1 job \(wrf, alice\)$/)).toBeInTheDocument();
  });

  it("the badge's icon and tone follow the verdict: success, neutral, warning, danger", () => {
    // The four tones look different, so each check below tells one from the others.
    const looks = (['success', 'neutral', 'warning', 'danger'] as const).map(badgeLook);
    expect(new Set(looks).size).toBe(4);
    mount('c001');
    const production = verdictBadge('In production');
    expect(production).toHaveClass(badgeLook('success'), { exact: true });
    expect(production.querySelector('.lucide-circle-check')).not.toBeNull();
    cleanup();
    mountInput(hostFixture('never-slurm'));
    const unknown = verdictBadge('State unknown');
    expect(unknown).toHaveClass(badgeLook('neutral'), { exact: true });
    expect(unknown.querySelector('.lucide-circle-question-mark')).not.toBeNull();
    cleanup();
    mount('c017');
    const out = verdictBadge('Out of production: 2 to fix');
    expect(out).toHaveClass(badgeLook('warning'), { exact: true });
    expect(out.querySelector('.lucide-triangle-alert')).not.toBeNull();
    expect(out.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    cleanup();
    mount('c330');
    const danger = verdictBadge('Out of production: 1 to fix');
    expect(danger).toHaveClass(badgeLook('danger'), { exact: true });
    expect(danger.querySelector('.lucide-octagon-alert')).not.toBeNull();
  });

  it('has four Open in buttons, each toasting its target', () => {
    const source = createSimulatorSource();
    mount('c017', { source, director: source.director, url: '/?range=6h' });
    const names = ['Grafana', 'Loki', 'Prometheus', 'Alertmanager'].map((n) => `Open in ${n}`);
    for (const name of names) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open in Grafana' }));
    expect(toast).toHaveBeenLastCalledWith('Grafana', {
      description: expect.stringContaining('var-host=c017'),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open in Alertmanager' }));
    expect(toast).toHaveBeenLastCalledWith('Alertmanager', {
      description: `Would open http://mg1:9093/#/alerts?filter=${encodeURIComponent('{host="c017"}')}`,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open in Prometheus' }));
    expect(toast).toHaveBeenLastCalledWith('Prometheus', {
      description: `Would open http://mg1:9090/query?g0.expr=${encodeURIComponent('{host="c017"} or {host="",node="c017"} or {host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"}')}`,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open in Loki' }));
    expect(toast).toHaveBeenLastCalledWith('Loki', {
      description: expect.stringContaining('/explore?panes='),
    });
    const { description } = vi.mocked(toast).mock.lastCall![1]!;
    const panes = new URL(String(description).replace('Would open ', '')).searchParams.get('panes');
    expect(panes).toContain(JSON.stringify('{job="syslog", host="c017"}'));
    expect(panes).toContain('"from":"now-6h"');
  });

  it('has no link to Loki on a site that does not name it in Grafana', () => {
    const source = createSimulatorSource();
    const config = { ...DEFAULT_CONFIG, logs: LIVE_DEFAULTS.logs };
    mount('c017', { source, director: source.director, config });
    expect(screen.getByRole('button', { name: 'Open in Grafana' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open in Loki' })).toBeNull();
  });

  it('opens Prometheus and Alertmanager by the labels of the site', () => {
    const source = createSimulatorSource();
    // c001 has no alert: its link takes the first label of the site.
    expect(source.getSnapshot().alerts.filter((a) => a.host === 'c001')).toEqual([]);
    const hosts = { ...DEFAULT_CONFIG.hosts, labels: ['nodename'], bmcName: 'bmc-{host}' };
    mount('c001', { source, director: source.director, config: { ...DEFAULT_CONFIG, hosts } });
    fireEvent.click(screen.getByRole('button', { name: 'Open in Alertmanager' }));
    expect(toast).toHaveBeenLastCalledWith('Alertmanager', {
      description: `Would open http://mg1:9093/#/alerts?filter=${encodeURIComponent('{nodename="c001"}')}`,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open in Prometheus' }));
    expect(toast).toHaveBeenLastCalledWith('Prometheus', {
      description: `Would open http://mg1:9090/query?g0.expr=${encodeURIComponent('{nodename="c001"} or {nodename="",instance=~"(c001|bmc-c001)(:[0-9]+)?"}')}`,
    });
  });

  it('each Open in button has its tooltip, on focus', async () => {
    mount('c017');
    const said = {
      Grafana: 'Open in Grafana',
      Loki: "Opens the host's logs in Grafana Explore.",
      Prometheus: 'Open in Prometheus',
      Alertmanager: 'Open in Alertmanager',
    };
    for (const [tool, text] of Object.entries(said)) {
      const button = screen.getByRole('button', { name: `Open in ${tool}` });
      await reactAct(async () => button.focus());
      expect(screen.getByRole('tooltip', { name: text })).toHaveClass('opacity-100');
    }
  });

  it('the Actions menu still draws every group it has: Supervision and Slurm on c017', () => {
    mount('c017');
    const menu = openActions();
    expect(menu.getByRole('menuitem', { name: /^Acknowledge error…/ })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: /^Resume/ })).toBeInTheDocument();
  });

  it('says State unknown with its reason on the why line on stale-slurm', () => {
    // Just after midnight, the data would date from the day before, and the line would say the day.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 14, 12) });
    const world = createWorld(Date.now());
    stale(world, 'slurm');
    mount('c098', { source: createSimulatorSource(world) });
    expect(screen.getByText('State unknown')).toBeInTheDocument();
    expect(screen.getByText(/^No fresh data from Slurm since \d\d:\d\d/)).toBeInTheDocument();
  });

  it('says "No data yet from Slurm" when Slurm never answered', () => {
    mountInput(hostFixture('never-slurm'));
    expect(screen.queryByText('In production')).toBeNull();
    expect(screen.getByText('State unknown')).toBeInTheDocument();
    expect(screen.getByText('No data yet from Slurm')).toBeInTheDocument();
  });

  it("gives Supervision's last pass, or Never probed, on the why line", () => {
    mountInput(hostFixture('never-supervision'));
    expect(
      screen.getByText(/^No fresh data from Supervision, last pass at (\d+ \w+ )?\d\d:\d\d/)
    ).toBeInTheDocument();
    cleanup();
    mountInput(hostFixture('never-probed'));
    expect(screen.getByText('Never probed')).toBeInTheDocument();
  });

  it('shows a claim while the state is unknown, and no line without one', () => {
    const claimButton = () =>
      screen.queryByRole('button', { name: /^(I'm on it|I'm done|Take over)$/ });
    // c098 is drained, and Slurm says nothing fresh: the drain is unknown, nothing counts. The
    // seeds put alice on it: with nobody on it, there is no line.
    const input = hostFixture('stale-slurm');
    const withClaim = (claim: { by: string; since: number } | null) => ({
      ...input,
      detail: { ...input.detail, store: { ...input.detail.store, claim } },
    });
    mountInput(withClaim(null));
    expect(screen.getByText('State unknown')).toBeInTheDocument();
    expect(claimButton()).toBeNull();
    cleanup();

    // Stale data does not say that nobody is on it: the store still holds mlefevre's claim.
    mountInput(withClaim({ by: 'mlefevre', since: Date.now() - 20 * 60_000 }));
    expect(screen.getByText(/^mlefevre is on it since /)).toBeInTheDocument();
    expect(claimButton()).toHaveAccessibleName('Take over');
  });

  it("offers I'm on it while a silenced alert holds the claim: svc4's NodeClockSkew", () => {
    // A silence mutes the alert, not the problem: the store's worker keeps a claim on it.
    mount('svc4');
    expect(screen.getByRole('button', { name: "I'm on it" })).toBeInTheDocument();
  });

  it('counts and marks nothing of a Supervision that never answered: c017 has its Resume only', () => {
    mountInput(hostFixture('never-supervision', 'c017'));
    const menu = openActions();
    expect(screen.getByRole('button', { name: 'Actions, 1 to handle' })).toBeInTheDocument();
    expect(menu.getAllByRole('img', { name: 'to handle' })).toHaveLength(1);
    expect(menu.getByRole('menuitem', { name: /Resume.*to handle/ })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: 'Acknowledge error…' })).toBeInTheDocument();
  });

  it('Probe now reads Probing… and is disabled while a probe job holds the host', () => {
    const source = mount('c001');
    expect(screen.getByRole('button', { name: 'Probe now' })).toBeEnabled();
    reactAct(() => {
      source.act.probe(['c001'], 'jdoe');
    });
    const busy = screen.getByRole('button', { name: 'Probing…' });
    expect(busy).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Probe now' })).toBeNull();
  });

  it('the Actions menu follows the state: c001', () => {
    mount('c001');
    const menu = openActions();
    expect(menu.getByRole('group', { name: 'Production' })).toBeInTheDocument();
    expect(menu.getByRole('group', { name: 'Supervision' })).toBeInTheDocument();
    expect(menu.getByRole('group', { name: 'Slurm' })).toBeInTheDocument();
    const ack = menu.getByRole('menuitem', { name: 'Acknowledge error…' });
    expect(ack).toBeDisabled();
    expect(ack).toHaveAccessibleDescription('Nothing to acknowledge: no latched error.');
    expect(menu.getByRole('menuitem', { name: 'Start maintenance…' })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: 'Add note…' })).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: 'Drain…' })).toBeInTheDocument();
    expect(menu.queryByRole('img', { name: 'to handle' })).toBeNull();
    expect(menu.queryByText('Edit inventory')).toBeNull();
    const names = [
      'Take out of production…',
      'Silence…',
      'Expire silence…',
      'Acknowledge error…',
      'Start maintenance…',
      'Add note…',
      'Drain…',
    ];
    const items = menu.getAllByRole('menuitem');
    expect(items).toHaveLength(names.length);
    items.forEach((el, i) => expect(el).toHaveAccessibleName(names[i]));
    // A line between two groups, none before the first or after the last.
    expect(menu.getAllByRole('separator')).toHaveLength(3);
  });

  it('on a source that only reads, the header has no claim, no Probe now and no menu', () => {
    mount('c017', { source: { ...createSimulatorSource(), can: CAN_NOTHING } });
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
    for (const name of ["I'm on it", 'Take over', 'Probe now', 'Power', /^Actions/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('on a source that can only silence, Silence… opens its dialog and is sent', () => {
    const real = createSimulatorSource();
    const silence = vi.fn(real.act.silence);
    const can = { ...CAN_NOTHING, silences: true };
    mount('c017', { source: { ...real, can, act: { ...real.act, silence } } });
    fireEvent.click(openActions().getByRole('menuitem', { name: /^Silence…/ }));
    const dialog = within(screen.getByRole('dialog', { name: /^Silence/ }));
    fireEvent.change(dialog.getByRole('textbox', { name: /^(Reason|Comment)/ }), {
      target: { value: 'cooling' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Create silence' }));
    expect(silence).toHaveBeenCalledOnce();
  });

  it('the Production group shows on a Slurm node in production only', () => {
    mount('c001');
    const group = within(openActions().getByRole('group', { name: 'Production' }));
    expect(group.getAllByRole('menuitem')).toHaveLength(1);
    expect(
      group.getByRole('menuitem', { name: 'Take out of production…' })
    ).toHaveAccessibleDescription(
      'Drains it in Slurm, then starts maintenance. Asks a reason first.'
    );
    cleanup();

    // Out of production, not a Slurm node, or a state unknown: no group.
    mount('c017');
    expect(openActions().queryByRole('group', { name: 'Production' })).toBeNull();
    cleanup();
    mount('io01');
    expect(openActions().queryByRole('group', { name: 'Production' })).toBeNull();
    cleanup();
    const world = createWorld(Date.now());
    stale(world, 'slurm');
    mount('c001', { source: createSimulatorSource(world) });
    expect(screen.getByText('State unknown')).toBeInTheDocument();
    expect(openActions().queryByRole('group', { name: 'Production' })).toBeNull();
  });

  it("Take out of production… is disabled with the run back's reason while one goes", () => {
    // A run back ends as the host reads in production: for that moment, the item says why.
    const source = createSimulatorSource();
    const snap = source.getSnapshot();
    const input = {
      detail: wholeDetail(source.hostDetail('c001')),
      sources: snap.sources,
      reads: snap.reads,
      alerts: [],
      events: [],
      now: snap.now,
    };
    const verdict = verdictOf(input, [], DEFAULT_CONFIG.hosts.verdictColor, () => '');
    render(
      <DataSourceProvider source={source}>
        <MemoryRouter>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
            <BatchRunner>
              <HostPageHeader
                input={input}
                verdict={verdict}
                paused={false}
                onPaused={() => {}}
                onOpen={() => {}}
                onAction={() => {}}
                running="back"
              />
            </BatchRunner>
          </RoleContext>
        </MemoryRouter>
      </DataSourceProvider>
    );
    const item = openActions().getByRole('menuitem', { name: /^Take out of production…/ });
    expect(item).toBeDisabled();
    expect(item).toHaveAccessibleDescription('Back to production is still running.');
  });

  it('the Actions menu follows the state: c017 has two dots', () => {
    mount('c017');
    const menu = openActions();
    expect(
      menu.getByRole('menuitem', { name: /Acknowledge error….*to handle/ })
    ).toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: /Resume.*to handle/ })).toBeInTheDocument();
    // The mark is a bare dot, named for a screen reader.
    expect(menu.getAllByRole('img', { name: 'to handle' })).toHaveLength(2);
  });

  it('the Actions menu follows the state: io01 has no Slurm group and End maintenance with its dot', () => {
    // As the fixture of the other host tests does: io01 enters maintenance.
    const source = createSimulatorSource();
    source.act.maintStart(['io01'], 'RAID rebuild', 'jdoe');
    mount('io01', { role: 'admin', source });
    const menu = openActions();
    expect(menu.getByRole('group', { name: 'Supervision' })).toBeInTheDocument();
    expect(menu.getByRole('group', { name: 'Inventory' })).toBeInTheDocument();
    expect(menu.queryByRole('group', { name: 'Slurm' })).toBeNull();
    expect(menu.getAllByRole('separator')).toHaveLength(2);
    expect(menu.getByRole('menuitem', { name: /End maintenance….*to handle/ })).toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /Start maintenance/ })).toBeNull();
    const edit = menu.getByRole('menuitem', { name: /Edit inventory/ });
    expect(edit).toBeDisabled();
    expect(edit).toHaveAccessibleDescription('Edits this host in the BlueBanquise inventory.');
    expect(menu.getByText('Coming next')).toBeInTheDocument();
  });

  it('offers End maintenance only when Supervision says maintenance: not on g013 with Supervision silent', () => {
    const input = hostFixture('never-supervision', 'g013');
    expect(input.detail.supervision.maintenance).not.toBeNull();
    mountInput(input);
    const menu = openActions();
    expect(menu.queryByRole('menuitem', { name: /End maintenance/ })).toBeNull();
    expect(menu.getByRole('menuitem', { name: 'Start maintenance…' })).toBeInTheDocument();
  });

  it('the operator has no Inventory group', () => {
    mount('c001');
    const menu = openActions();
    expect(menu.queryByRole('group', { name: 'Inventory' })).toBeNull();
  });

  it('each item is described by its description', () => {
    mount('c017');
    const menu = openActions();
    expect(menu.getByRole('menuitem', { name: /Acknowledge error…/ })).toHaveAccessibleDescription(
      'Clears the latched error. If the problem is still there, the next pass writes a new one.'
    );
    expect(menu.getByRole('menuitem', { name: /Resume/ })).toHaveAccessibleDescription(
      'The node takes jobs again.'
    );
    expect(menu.getByRole('menuitem', { name: 'Add note…' })).toHaveAccessibleDescription(
      'A note for the team, kept by BBUI.'
    );
    expect(menu.getByRole('menuitem', { name: /Start maintenance…/ })).toHaveAccessibleDescription(
      'The probe loop skips this host: no event and no action until it ends.'
    );
  });

  it('describes the Power items', () => {
    mount('c212');
    const menu = openPower();
    expect(menu.getByRole('menuitem', { name: 'Power reset…' })).toHaveAccessibleDescription(
      'Running jobs on it are killed. Asks first.'
    );
    expect(menu.getByRole('menuitem', { name: 'Network (PXE)…' })).toHaveAccessibleDescription(
      'Reinstalls the node at its next boot.'
    );
  });

  it('Power on… is disabled with "Already on." on c001', () => {
    mount('c001');
    const menu = openPower();
    const on = menu.getByRole('menuitem', { name: 'Power on…' });
    expect(on).toBeDisabled();
    expect(on).toHaveAccessibleDescription('Already on.');
    expect(menu.getByRole('menuitem', { name: 'Power off…' })).toBeEnabled();
  });

  it('Power off is disabled with "Already off." on c212', () => {
    mount('c212');
    const menu = openPower();
    const off = menu.getByRole('menuitem', { name: 'Power off…' });
    expect(off).toBeDisabled();
    expect(off).toHaveAccessibleDescription('Already off.');
    expect(menu.getByRole('menuitem', { name: 'Power on…' })).toBeEnabled();
  });

  it('disables nothing in Power when Operation has no fresh data', () => {
    const world = createWorld(Date.now());
    stale(world, 'operation');
    mount('c001', { source: createSimulatorSource(world) });
    const menu = openPower();
    expect(menu.getByRole('menuitem', { name: 'Power on…' })).toBeEnabled();
    expect(menu.getByRole('menuitem', { name: 'Power off…' })).toBeEnabled();
  });

  it("Acknowledge error… asks a reason, sends act.ack(['c017'], reason, 'jdoe') and toasts 'Acknowledge error c017'", () => {
    const real = createSimulatorSource();
    const ack = vi.fn(real.act.ack);
    mount('c017', { source: { ...real, act: { ...real.act, ack } } as DataSource });
    fireEvent.click(openActions().getByRole('menuitem', { name: /Acknowledge error…/ }));
    const dialog = screen.getByRole('dialog', { name: 'Acknowledge error on c017' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'fixed' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Acknowledge error on c017' }));
    expect(ack).toHaveBeenCalledWith(['c017'], 'fixed', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Acknowledge error c017', expect.anything());
    // The dialog stays, turned into its result: Close ends it.
    expect(dialog).toHaveAccessibleName(/^Acknowledge error on c017: \d of 1 done$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Acknowledge error… writes its journal entry', () => {
    const real = createSimulatorSource();
    const recordAction = vi.fn(real.store.recordAction);
    mount('c017', {
      source: { ...real, store: { ...real.store, recordAction } } as DataSource,
    });
    fireEvent.click(openActions().getByRole('menuitem', { name: /Acknowledge error…/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'fixed' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Acknowledge error on c017' }));
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: ['c017'], action: 'Acknowledge error', text: 'fixed' },
      'jdoe'
    );
  });

  it('Add note… writes to the store', async () => {
    const real = createSimulatorSource();
    const addNote = vi.fn(real.store.addNote);
    mount('c017', { source: { ...real, store: { ...real.store, addNote } } as DataSource });
    fireEvent.click(openActions().getByRole('menuitem', { name: 'Add note…' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByRole('textbox', { name: /Note/ }), {
      target: { value: 'RMA 88231' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Add note' }));
    expect(addNote).toHaveBeenCalledWith(['c017'], 'RMA 88231', 'jdoe');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Note added to c017'));
  });

  it('the Add note dialog calls the text a note when it refuses it', () => {
    mount('c017');
    fireEvent.click(openActions().getByRole('menuitem', { name: 'Add note…' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByRole('textbox', { name: /Note/ }), {
      target: { value: 'x'.repeat(1001) },
    });
    expect(dialog.getByText('At most 1000 characters: this note has 1001.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Add note' })).toBeDisabled();
  });

  it('Power off… asks first: a reason, and its impact', () => {
    const real = createSimulatorSource();
    const power = vi.fn(real.act.power);
    mount('c001', { source: { ...real, act: { ...real.act, power } } as DataSource });
    fireEvent.click(openPower().getByRole('menuitem', { name: 'Power off…' }));
    expect(power).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog', { name: 'Power off c001' }));
    expect(dialog.getByRole('list', { name: 'Impact' })).toBeInTheDocument();
    const confirm = dialog.getByRole('button', { name: 'Power off c001' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'PSU swap' },
    });
    fireEvent.click(confirm);
    expect(power).toHaveBeenCalledWith(['c001'], 'off', 'jdoe');
  });

  it('Power on asks a reason', () => {
    const real = createSimulatorSource();
    const power = vi.fn(real.act.power);
    mount('c212', { source: { ...real, act: { ...real.act, power } } as DataSource });
    fireEvent.click(openPower().getByRole('menuitem', { name: /^Power on/ }));
    expect(power).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog', { name: 'Power on c212' }));
    expect(dialog.getByText('Kept in the BBUI journal, signed jdoe.')).toBeInTheDocument();
    const confirm = dialog.getByRole('button', { name: 'Power on c212' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'PSU swapped' },
    });
    fireEvent.click(confirm);
    expect(power).toHaveBeenCalledWith(['c212'], 'on', 'jdoe');
  });

  it('Resume asks a reason and writes it in the journal', () => {
    const real = createSimulatorSource();
    const resume = vi.fn(real.act.resume);
    const recordAction = vi.fn(real.store.recordAction);
    mount('c017', {
      source: {
        ...real,
        act: { ...real.act, resume },
        store: { ...real.store, recordAction },
      } as DataSource,
    });
    fireEvent.click(openActions().getByRole('menuitem', { name: /^Resume/ }));
    expect(resume).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Resume c017' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'fan replaced' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resume c017' }));
    expect(resume).toHaveBeenCalledWith(['c017'], 'jdoe');
    expect(recordAction).toHaveBeenCalledWith(
      expect.objectContaining({ hosts: ['c017'], action: 'Resume', text: 'fan replaced' }),
      'jdoe'
    );
    // The dialog turns into its result, node by node.
    expect(dialog).toHaveAccessibleName(/^Resume c017: \d of 1 done$/);
  });

  it('Network (PXE)… asks a reason too, then sets the next boot', () => {
    const real = createSimulatorSource();
    const power = vi.fn(real.act.power);
    mount('c001', { source: { ...real, act: { ...real.act, power } } as DataSource });
    fireEvent.click(openPower().getByRole('menuitem', { name: 'Network (PXE)…' }));
    expect(power).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog', { name: 'Next boot: network (PXE) on c001' }));
    fireEvent.change(dialog.getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'reinstall' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Next boot: network (PXE) on c001' }));
    expect(power).toHaveBeenCalledWith(['c001'], 'pxe', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Next boot: network (PXE) c001', expect.anything());
  });

  it('a downgrade with a dialog open closes it and sends nothing', () => {
    const real = createSimulatorSource();
    const ack = vi.fn(real.act.ack);
    mount('c017', { source: { ...real, act: { ...real.act, ack } } as DataSource });
    fireEvent.click(openActions().getByRole('menuitem', { name: /Acknowledge error…/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Become viewer'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(ack).not.toHaveBeenCalled();
  });

  it('gives the focus back to the Actions button when a dialog closes', () => {
    mount('c017');
    fireEvent.click(openActions().getByRole('menuitem', { name: 'Add note…' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /^Actions/ })).toHaveFocus();
  });

  it('a role change closes the take-out dialog, and sends nothing', () => {
    const real = createSimulatorSource();
    const drain = vi.fn(real.act.drain);
    mount('c001', { source: { ...real, act: { ...real.act, drain } } as DataSource });
    fireEvent.click(openActions().getByRole('menuitem', { name: /^Take out of production…/ }));
    const dialog = screen.getByRole('dialog', { name: 'Take c001 out of production' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'PSU swap' },
    });
    // An operator who becomes an admin can still act: the dialog closes all the same, as every
    // action dialog does on a role change.
    fireEvent.click(screen.getByText('Become admin'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(drain).not.toHaveBeenCalled();
  });

  it('does not reopen a dialog closed by a downgrade when the role comes back', () => {
    mount('c017');
    fireEvent.click(openActions().getByRole('menuitem', { name: /Acknowledge error…/ }));
    fireEvent.click(screen.getByText('Become viewer'));
    fireEvent.click(screen.getByText('Become operator'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves the focus to the heading when Probe now disables itself', () => {
    mount('c001');
    const probe = screen.getByRole('button', { name: 'Probe now' });
    reactAct(() => probe.focus());
    fireEvent.click(probe);
    expect(screen.getByRole('button', { name: 'Probing…' })).toBeDisabled();
    expect(document.body).not.toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: 'c001' })).toHaveFocus();
  });
});
