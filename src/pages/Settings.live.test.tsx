import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configFile } from '../app/configOverrides';
import { ConfigContext, LIVE_DEFAULTS, validateConfig, type Config } from '../config';
import { down, hang, HOSTS, json } from '../live/fixtures/site';
import { openLive } from './fixtures/livePage';
import { ReadOnlySettings } from './settings/ReadOnlySettings';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-24T10:00:00Z') });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

/** A site's config.json, with a value of its own for each setting but Loki's link and Thanos. */
const FILE = {
  clusterName: 'zephyr',
  links: {
    grafana: 'https://grafana.example.org/d/node',
    explore: '',
    alertmanager: 'https://alertmanager.example.org',
    prometheus: 'https://prometheus.example.org',
    thanos: '',
  },
  customLinks: [
    { name: 'Wiki', url: 'https://wiki.example.org/cluster' },
    { name: 'Ticketing', url: 'https://tickets.example.org', operatorsOnly: true },
  ],
  wikiUrl: 'https://docs.example.org/bbui',
  slurm: {
    partitionsLayout: 'table',
    partitionsCardsMax: '7',
    timeZone: 'Europe/Paris',
    outOfProduction: 'reason',
    nodesLayout: 'tiles',
  },
  hosts: {
    verdictColor: 'worst',
    labels: ['nodename', 'host'],
    bmcName: 'bmc-{host}',
    rackPrefix: ['rack', 'bay'],
    islandPrefix: [],
  },
  kpis: {
    cpuAllocated: 'sum(my_cpus_used) / sum(my_cpus)',
    gpuAllocated: 'sum(my_gpus_used) / sum(my_gpus)',
    clusterPower: 'sum(my_watts)',
    jobsRunning: 'sum(my_jobs)',
    jobsPending: 'sum(my_queue)',
    storageUsed: 'max by (mountpoint) (my_disks)',
  },
  alerts: {
    groupBy: 'cause',
    hostDown: 'alertname="HostDown", job=~".+_node"',
    ignore: 'alertname="Watchdog"',
    clusterWide: ['QueueFull', 'NoGpuLeft'],
  },
  logs: {
    selector: '{job="journal", site="north"}',
    labels: { host: 'hostname', unit: 'service', level: 'severity', group: 'fn' },
    datasource: 'P8E80F9AEF21F6940',
  },
  overview: {
    downRedPercent: 10,
    downRedRack: false,
    tilesLook: 'rings-compact',
    cpuGpuTile: false,
    tilesColor: 'alerts',
    needsRows: 5,
    serviceJobs: { alertmanager: null, loki: 'loki' },
    serviceHosts: 'mg[1-2]',
    map: false,
    widgets: [['happened'], ['load']],
    forms: { queue: 'reasons', plans: 'list', storage: 'curves' },
  },
  maps: { layout: 'bars', hostsMax: 20, marksMax: 500 },
  operations: {
    stormWindowMin: 6,
    stormRackPercent: 80,
    ageAmberMin: 25,
    ageRedMin: 90,
    noUpdateMin: 240,
  },
  nodeMapStyle: {
    preset: 'contrast',
    // Not in the order of the legend, which the page follows.
    states: {
      alerts: { critical: { intent: 'pink', fill: 'solid', shape: 'diamond' } },
      slurm: {
        down: { intent: 'orange', fill: 'solid', shape: 'diamond' },
        idle: { intent: 'teal', fill: 'hollow', shape: 'square' },
      },
    },
  },
};
const { config: CONFIG, warning } = validateConfig(FILE, LIVE_DEFAULTS);

const main = () => screen.getByRole('main');
const cards = () =>
  within(main())
    .getAllByRole('heading', { level: 2 })
    .map((h) => h.textContent);
const card = (name: string) => screen.getByRole('region', { name });
/** What a screen reader says after a value that the site leaves as BBUI came. */
const DEFAULT = ' (default)';
/** The rows of a card, each as its name and its value, whether the site set it or not. */
const rows = (name: string) =>
  within(card(name))
    .getAllByRole('term')
    .map((term) => [term.textContent, term.nextElementSibling!.textContent!.replace(DEFAULT, '')]);
/** The names of the values shown as set by the site, or as BBUI came: a gray one says so aloud. */
function named(set: boolean) {
  return within(main())
    .getAllByRole('term')
    .filter((term) => {
      const value = term.nextElementSibling!;
      const gray =
        value.firstElementChild?.classList.contains('text-(--color-text-secondary)') ?? false;
      expect(value.textContent!.endsWith(DEFAULT), term.textContent!).toBe(gray);
      return gray !== set;
    })
    .map((term) => term.textContent);
}

/** Each key of the configuration, and the name of its line. */
const LINES: Record<string, string> = {
  clusterName: 'Cluster name',
  'links.grafana': 'Grafana',
  'links.explore': 'Loki',
  'links.alertmanager': 'Alertmanager',
  'links.prometheus': 'Prometheus',
  'links.thanos': 'Thanos',
  customLinks: 'Custom links',
  wikiUrl: 'Wiki of BBUI',
  'overview.downRedPercent': 'The nodes tile turns red at',
  'overview.downRedRack': 'Red too when a whole rack is down',
  'overview.tilesLook': 'Charts in the tiles',
  'overview.cpuGpuTile': 'CPU and GPU tile',
  'overview.tilesColor': 'Colored tiles',
  'overview.needsRows': 'Rows in What needs someone',
  'overview.serviceJobs': 'Scrape jobs of the services',
  'overview.serviceHosts': 'Hosts with their services',
  'overview.map': 'Cluster map on the Overview',
  'overview.widgets': 'Widgets of the Overview',
  'overview.forms': 'Forms of the widgets',
  'maps.layout': 'Layout',
  'maps.hostsMax': 'A tile per host up to',
  'maps.marksMax': 'A mark per host up to',
  'slurm.nodesLayout': 'Nodes of a small cluster',
  'slurm.partitionsLayout': 'Partitions layout',
  'slurm.partitionsCardsMax': 'Cards limit',
  'slurm.outOfProduction': 'Nodes out of production',
  'slurm.timeZone': 'Slurm time zone',
  'alerts.groupBy': 'Group the alerts',
  'hosts.verdictColor': 'Color of a host out of production',
  'nodeMapStyle.preset': 'Preset',
  'nodeMapStyle.states': 'Edited states',
  'operations.stormWindowMin': 'Group the same cause within',
  'operations.stormRackPercent': 'A rack counts as whole past',
  'operations.ageAmberMin': 'Age turns amber at',
  'operations.ageRedMin': 'Age turns red at',
  'operations.noUpdateMin': 'No update after',
  'alerts.hostDown': 'Host down alert',
  'alerts.ignore': 'Ignored alerts',
  'alerts.clusterWide': 'Cluster-wide alerts',
  'hosts.labels': 'Labels that name the host',
  'hosts.bmcName': 'Name of a BMC',
  'hosts.rackPrefix': 'Racks: groups that start with',
  'hosts.islandPrefix': 'Islands: groups that start with',
  'logs.selector': 'Selector',
  'logs.labels.host': 'Label of the host',
  'logs.labels.unit': 'Label of the unit',
  'logs.labels.level': 'Label of the level',
  'logs.labels.group': 'Label of the group',
  'logs.datasource': 'Loki in Grafana',
  'kpis.cpuAllocated': 'CPU allocated',
  'kpis.gpuAllocated': 'GPU allocated',
  'kpis.clusterPower': 'Power',
  'kpis.jobsRunning': 'Jobs running',
  'kpis.jobsPending': 'Jobs pending',
  'kpis.storageUsed': 'Storage used',
  'kpis.storageFree': 'Storage free',
};
/** A value of its own for each key that FILE leaves at its default. */
const OTHERS: Record<string, unknown> = {
  'links.explore': 'https://grafana.example.org/explore',
  'links.thanos': 'https://thanos.example.org',
  'kpis.storageFree': 'min by (mountpoint) (my_disks)',
};
/** The objects that one line shows whole. */
const WHOLE = ['overview.serviceJobs', 'overview.forms', 'nodeMapStyle.states'];
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const keysOf = (value: object, prefix = ''): string[] =>
  Object.entries(value).flatMap(([name, part]: [string, unknown]) => {
    const key = `${prefix}${name}`;
    return isObject(part) && !WHOLE.includes(key) ? keysOf(part, `${key}.`) : [key];
  });
const valueAt = (config: Config, key: string) =>
  (key === '' ? [] : key.split('.')).reduce<unknown>(
    (part, name) => (part as Record<string, unknown>)[name],
    config
  );
/** The defaults, but for one key. */
function withKey(key: string, value: unknown): Config {
  const config = structuredClone(LIVE_DEFAULTS);
  const names = key.split('.');
  const last = names.pop()!;
  (valueAt(config, names.join('.')) as Record<string, unknown>)[last] = value;
  return config;
}
/** The anchor of a heading of the wiki. */
const anchorOf = (title: string) => title.toLowerCase().replace('.', '').replaceAll(' ', '-');
/** The values alone, with no site around them. */
const showValues = (config: Config) =>
  render(
    <main>
      <ConfigContext.Provider value={{ config, warning: null }}>
        <ReadOnlySettings />
      </ConfigContext.Provider>
    </main>
  );

describe('the settings of a live site', () => {
  it('shows an admin each setting, with the value in use', async () => {
    expect(warning).toBeNull();
    await openLive('/settings', {}, 'admin', CONFIG);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    expect(main()).toHaveTextContent(
      "These settings come from the site's config.json. To change one, edit its template or the BBUI_* variables on the server, then restart BBUI. In gray, what the site leaves as BBUI came."
    );
    // A fixed sentence: a screen reader does not announce it.
    expect(within(main()).queryByRole('alert')).toBeNull();
    expect(cards()).toEqual([
      'General',
      'Overview',
      'Cluster map',
      'Slurm',
      'Alerts',
      'Host page',
      'Node map',
      'Operations',
      'Alerts and hosts',
      'Logs',
      'Metrics',
      'config.json',
    ]);
    expect(rows('General')).toEqual([
      ['Cluster name', 'zephyr'],
      ['Grafana', 'https://grafana.example.org/d/node'],
      ['Loki', 'Not set'],
      ['Alertmanager', 'https://alertmanager.example.org'],
      ['Prometheus', 'https://prometheus.example.org'],
      ['Thanos', 'Not set'],
      ['Custom links', expect.any(String)],
      ['Wiki of BBUI', 'https://docs.example.org/bbui/'],
    ]);
    const links = within(card('General')).getByRole('list', { name: 'Custom links' });
    const [wiki, ticketing, ...others] = within(links).getAllByRole('listitem');
    expect(wiki).toHaveTextContent(/^Wiki ?https:\/\/wiki\.example\.org\/cluster$/);
    expect(ticketing).toHaveTextContent(
      /^Ticketing ?Operators only ?https:\/\/tickets\.example\.org$/
    );
    expect(others).toEqual([]);
    expect(rows('Overview')).toEqual([
      ['The nodes tile turns red at', '10 % of the nodes down'],
      ['Red too when a whole rack is down', 'No'],
      ['Charts in the tiles', 'Rings compact'],
      ['CPU and GPU tile', 'No'],
      ['Colored tiles', 'Alerts'],
      ['Rows in What needs someone', '5'],
      ['Scrape jobs of the services', 'bluebanquise_supervision, prometheus_master, loki'],
      ['Hosts with their services', 'mg[1-2]'],
      ['Cluster map on the Overview', 'No'],
      ['Widgets of the Overview', 'Line 2: What happenedLine 3: Load and power'],
      ['Forms of the widgets', 'Slurm queue: ReasonsMaintenances: ListStorage: Curves'],
    ]);
    expect(rows('Cluster map')).toEqual([
      ['Layout', 'Bars'],
      ['A tile per host up to', '20 hosts'],
      ['A mark per host up to', '500 hosts'],
    ]);
    expect(rows('Slurm')).toEqual([
      ['Nodes of a small cluster', 'Tiles'],
      ['Partitions layout', 'Table'],
      ['Cards limit', '7, with Auto'],
      ['Nodes out of production', 'By reason'],
      ['Slurm time zone', 'Europe/Paris'],
    ]);
    expect(rows('Alerts')).toEqual([['Group the alerts', 'By cause']]);
    expect(rows('Host page')).toEqual([['Color of a host out of production', 'Worst system']]);
    expect(rows('Node map')).toEqual([
      ['Preset', 'High contrast'],
      ['Edited states', expect.any(String)],
    ]);
    const states = within(card('Node map')).getByRole('list', { name: 'Edited states' });
    expect(
      within(states)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([
      'Slurm, Idle: Teal, hollow, square',
      'Slurm, Down: Orange, solid, diamond',
      'Alerts, Critical: Pink, solid, diamond',
    ]);
    expect(rows('Operations')).toEqual([
      ['Group the same cause within', '6 min'],
      ['A rack counts as whole past', '80 %'],
      ['Age turns amber at', '25 min'],
      ['Age turns red at', '90 min'],
      ['No update after', '240 min'],
    ]);
    expect(rows('Alerts and hosts')).toEqual([
      ['Host down alert', 'alertname="HostDown", job=~".+_node"'],
      ['Ignored alerts', 'alertname="Watchdog"'],
      ['Cluster-wide alerts', 'QueueFull, NoGpuLeft'],
      ['Labels that name the host', 'nodename, host'],
      ['Name of a BMC', 'bmc-{host}'],
      ['Racks: groups that start with', 'rack, bay'],
      ['Islands: groups that start with', 'None'],
    ]);
    expect(rows('Logs')).toEqual([
      ['Selector', '{job="journal", site="north"}'],
      ['Label of the host', 'hostname'],
      ['Label of the unit', 'service'],
      ['Label of the level', 'severity'],
      ['Label of the group', 'fn'],
      ['Loki in Grafana', 'P8E80F9AEF21F6940'],
    ]);
    expect(rows('Metrics')).toEqual([
      ['CPU allocated', 'sum(my_cpus_used) / sum(my_cpus)'],
      ['GPU allocated', 'sum(my_gpus_used) / sum(my_gpus)'],
      ['Power', 'sum(my_watts)'],
      ['Jobs running', 'sum(my_jobs)'],
      ['Jobs pending', 'sum(my_queue)'],
      ['Storage used', 'max by (mountpoint) (my_disks)'],
      ['Storage free', 'Not set'],
    ]);
  });

  it('says what is not set, and nothing of the demo', async () => {
    // What a demo on the same address left in the browser.
    localStorage.setItem('bbui.sources', JSON.stringify({ loki: 'http://loki.demo:3100' }));
    await openLive('/settings', {}, 'admin');
    expect(rows('General')).toEqual([
      ['Cluster name', 'Cluster'],
      ...['Grafana', 'Loki', 'Alertmanager', 'Prometheus', 'Thanos'].map((l) => [l, 'Not set']),
      ['Custom links', 'None'],
      ['Wiki of BBUI', 'https://sckyzo.github.io/bluebanquise-ui/'],
    ]);
    expect(rows('Overview')).toEqual([
      ['The nodes tile turns red at', '5 % of the nodes down'],
      ['Red too when a whole rack is down', 'Yes'],
      ['Charts in the tiles', 'Bars'],
      ['CPU and GPU tile', 'Yes'],
      ['Colored tiles', 'All'],
      ['Rows in What needs someone', 'Auto'],
      ['Scrape jobs of the services', 'bluebanquise_supervision, alertmanager, prometheus_master'],
      ['Hosts with their services', 'None'],
      ['Cluster map on the Overview', 'Yes'],
      ['Widgets of the Overview', 'Line 2: Load and power, What happened'],
      ['Forms of the widgets', 'Slurm queue: PartitionsMaintenances: TimelineStorage: Bars'],
    ]);
    expect(rows('Cluster map')).toEqual([
      ['Layout', 'Auto'],
      ['A tile per host up to', '60 hosts'],
      ['A mark per host up to', '1000 hosts'],
    ]);
    expect(rows('Slurm')).toEqual([
      ['Nodes of a small cluster', 'Auto'],
      ['Partitions layout', 'Auto'],
      ['Cards limit', '4, with Auto'],
      ['Nodes out of production', 'Auto'],
      ['Slurm time zone', "Not set, the browser's own"],
    ]);
    expect(rows('Alerts')).toEqual([['Group the alerts', 'By name']]);
    expect(rows('Host page')).toEqual([['Color of a host out of production', 'By risk']]);
    expect(rows('Node map')).toEqual([
      ['Preset', 'BlueBanquise'],
      ['Edited states', 'None'],
    ]);
    expect(rows('Alerts and hosts').slice(0, 3)).toEqual([
      ['Host down alert', 'alertname="NodeDown"'],
      ['Ignored alerts', 'None'],
      ['Cluster-wide alerts', 'None'],
    ]);
    expect(rows('Logs')).toEqual([
      ['Selector', '{job="syslog"}'],
      ['Label of the host', 'host'],
      ['Label of the unit', 'app'],
      ['Label of the level', 'level'],
      ['Label of the group', 'Not set'],
      ['Loki in Grafana', 'Not set'],
    ]);
    expect(main()).not.toHaveTextContent(/demo|simulated|phase 2|mg1|:3100/i);
  });

  it('has a line in the wiki for each key, with its name on the page', () => {
    const page = readFileSync('wiki/configure/settings.md', 'utf8');
    const lines = page.split('\n').filter((line) => line.startsWith('| '));
    for (const [key, label] of Object.entries(LINES)) {
      const line = lines.filter((l) => l.split(' | ')[1]!.includes(`\`${key}\``));
      expect(line, key).toHaveLength(1);
      expect(line[0]!.split(' | ')[0], key).toContain(label);
    }
  });

  it('has a "?" on each section, which opens its place in the copy of the wiki', () => {
    showValues(CONFIG);
    const keys: string[] = [];
    for (const name of cards() as string[]) {
      fireEvent.click(screen.getByRole('button', { name: `Help, ${name}` }));
      const help = screen.getByRole('dialog', { name: `Help, ${name}` });
      expect(within(help).getByRole('link')).toHaveAttribute(
        'href',
        `https://docs.example.org/bbui/configure/settings/#${anchorOf(name)}`
      );
      keys.push(...(help.querySelector('code')?.textContent.split(', ') ?? []));
      fireEvent.keyDown(help, { key: 'Escape' });
    }
    // Together they name every key, or the object it is in.
    const named = (key: string) => keys.some((k) => key === k || key.startsWith(`${k}.`));
    expect(Object.keys(LINES).filter((key) => !named(key))).toEqual([]);
  });

  it('says None for the wiki, and takes the links away, with none', () => {
    showValues(validateConfig({ wikiUrl: 'none' }, LIVE_DEFAULTS).config);
    expect(rows('General')).toContainEqual(['Wiki of BBUI', 'None']);
    fireEvent.click(screen.getByRole('button', { name: 'Help, Logs' }));
    const help = screen.getByRole('dialog', { name: 'Help, Logs' });
    expect(help).toHaveTextContent('In config.json: logs');
    expect(within(help).queryByRole('link')).toBeNull();
  });

  it('tells the values of the site from the ones BBUI came with', async () => {
    await openLive('/settings', {}, 'admin', CONFIG);
    // The file gives these no value of its own.
    expect(named(false)).toEqual(['Loki', 'Thanos', 'Storage free']);
  });

  it('has a line for each key of the configuration, and no other', () => {
    expect(Object.keys(LINES).sort()).toEqual(keysOf(LIVE_DEFAULTS).sort());
    showValues(CONFIG);
    expect(
      within(main())
        .getAllByRole('term')
        .map((term) => term.textContent)
        .sort()
    ).toEqual(Object.values(LINES).sort());
  });

  it.each(Object.entries(LINES))('tells that the site set %s alone', (key, label) => {
    showValues(withKey(key, OTHERS[key] ?? valueAt(CONFIG, key)));
    expect(named(true)).toEqual([label]);
  });

  it('shows as BBUI came what the file writes with the same value', async () => {
    const file: unknown = JSON.parse(JSON.stringify(configFile(LIVE_DEFAULTS)));
    await openLive('/settings', {}, 'admin', validateConfig(file, LIVE_DEFAULTS).config);
    expect(named(true)).toEqual([]);
  });

  it('says that the instance label alone names the host when the site lists no other', async () => {
    const hosts = { ...LIVE_DEFAULTS.hosts, labels: [] };
    await openLive('/settings', {}, 'admin', { ...LIVE_DEFAULTS, hosts });
    expect(rows('Alerts and hosts')).toContainEqual([
      'Labels that name the host',
      'None, instance only',
    ]);
  });

  it('is read only: no tab, no field and no Save', async () => {
    await openLive('/settings', {}, 'admin', CONFIG);
    for (const role of ['tab', 'textbox', 'spinbutton', 'radio', 'switch', 'combobox']) {
      expect(within(main()).queryAllByRole(role), role).toEqual([]);
    }
    expect(main().querySelector('form')).toBeNull();
    expect(
      within(main())
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent)
        .filter((name) => !name.startsWith('Help, '))
    ).toEqual(['Download config.json']);
  });

  it('downloads the values in use', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:config');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await openLive('/settings', {}, 'admin', CONFIG);
    expect(card('config.json')).toHaveTextContent(
      'The values in use here, in the shape of the deployed file'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    const file = JSON.parse(await (create.mock.calls[0]![0] as Blob).text()) as unknown;
    expect(validateConfig(file, LIVE_DEFAULTS)).toEqual({ config: CONFIG, warning: null });
  });

  it.each([
    ['has not answered yet', hang],
    ['does not answer', down],
  ])('keeps the rack threshold while the federator %s', async (_, answer) => {
    await openLive('/settings', { [HOSTS]: answer }, 'admin');
    expect(rows('Operations')).toContainEqual(['A rack counts as whole past', '75 %']);
  });

  it('keeps it when no host has a rack: it says when a slice of the nodes is whole', async () => {
    const hosts = [{ host: 'c017', group: 'fn_compute', groups: ['fn_compute'] }];
    await openLive('/settings', { [HOSTS]: () => json({ hosts }) }, 'admin');
    expect(rows('Operations')).toContainEqual(['A rack counts as whole past', '75 %']);
  });

  it('opens for an admin from an old link to a tab of the form', async () => {
    await openLive('/settings?tab=data', {}, 'admin', CONFIG);
    expect(cards()).toContain('General');
    expect(rows('General')).toContainEqual(['Cluster name', 'zephyr']);
  });

  it.each([
    ['viewer', '/settings'],
    ['operator', '/settings'],
    ['viewer', '/settings?tab=data'],
    ['operator', '/settings?tab=data'],
  ] as const)('sends the %s who opens %s to Profile', async (role, path) => {
    const { router } = await openLive(path, {}, role, CONFIG);
    expect(router.state.location.pathname).toBe('/profile');
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull();
  });
});
