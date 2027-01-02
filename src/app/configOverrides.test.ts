import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_LINKS_MAX, DEFAULT_CONFIG, LIVE_DEFAULTS, validateConfig } from '../config';
import {
  applyOverrides,
  clearOverrides,
  configFile,
  loadOverrides,
  saveOverrides,
} from './configOverrides';

describe('config overrides', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('an override replaces the deployed value', () => {
    const merged = applyOverrides(DEFAULT_CONFIG, {
      clusterName: 'orion',
      links: { grafana: 'https://g.example/d/x' },
      slurm: { partitionsCardsMax: 8 },
    });
    expect(merged.clusterName).toBe('orion');
    expect(merged.links.grafana).toBe('https://g.example/d/x');
    expect(merged.links.prometheus).toBe(DEFAULT_CONFIG.links.prometheus);
    expect(merged.slurm).toEqual({ ...DEFAULT_CONFIG.slurm, partitionsCardsMax: 8 });
  });

  it.each([null, 'https://docs.example/bbui/'])('keeps %j, the deployed wiki', (wikiUrl) => {
    const deployed = { ...DEFAULT_CONFIG, wikiUrl };
    const merged = applyOverrides(deployed, { clusterName: 'orion' });
    expect(merged.wikiUrl).toBe(wikiUrl);
    // And the downloaded file gives it back.
    expect(validateConfig(JSON.parse(configFile(merged))).config.wikiUrl).toBe(wikiUrl);
  });

  it('an invalid override keeps the deployed value', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      links: { ...DEFAULT_CONFIG.links, grafana: 'http://g/' },
    };
    const merged = applyOverrides(deployed, { links: { grafana: 'ftp://x' } });
    expect(merged.links.grafana).toBe('http://g/');
  });

  it.each([
    ['clusterName', { clusterName: '  ' }, (c: typeof DEFAULT_CONFIG) => c.clusterName, 'atlas-2'],
    [
      'partitionsLayout',
      { slurm: { partitionsLayout: 'grid' } },
      (c: typeof DEFAULT_CONFIG) => c.slurm.partitionsLayout,
      'table',
    ],
    [
      'partitionsCardsMax',
      { slurm: { partitionsCardsMax: 0 } },
      (c: typeof DEFAULT_CONFIG) => c.slurm.partitionsCardsMax,
      9,
    ],
    [
      'outOfProduction',
      { slurm: { outOfProduction: 'nodes' } },
      (c: typeof DEFAULT_CONFIG) => c.slurm.outOfProduction,
      'reason',
    ],
    [
      'nodesLayout',
      { slurm: { nodesLayout: 'cards' } },
      (c: typeof DEFAULT_CONFIG) => c.slurm.nodesLayout,
      'tiles',
    ],
  ])('an invalid %s override keeps the deployed value', (_name, override, read, expected) => {
    const deployed = {
      ...DEFAULT_CONFIG,
      clusterName: 'atlas-2',
      slurm: {
        partitionsLayout: 'table' as const,
        partitionsCardsMax: 9,
        timeZone: null,
        outOfProduction: 'reason' as const,
        nodesLayout: 'tiles' as const,
      },
    };
    expect(read(applyOverrides(deployed, override as never))).toBe(expected);
  });

  it('a valid override equal to the built-in default wins over a different deployed value', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      links: { ...DEFAULT_CONFIG.links, grafana: 'http://g/' },
    };
    const merged = applyOverrides(deployed, { links: { grafana: DEFAULT_CONFIG.links.grafana } });
    expect(merged.links.grafana).toBe('http://mg1:3000/d/bb-node/node');
  });

  it('configFile round-trips through validateConfig with no warning', () => {
    const config = applyOverrides(DEFAULT_CONFIG, {
      clusterName: 'orion',
      slurm: {
        partitionsLayout: 'table',
        partitionsCardsMax: 6,
        outOfProduction: 'node',
        nodesLayout: 'map',
      },
    });
    const text = configFile(config);
    expect(JSON.parse(text).slurm.partitionsCardsMax).toBe('6');
    expect(validateConfig(JSON.parse(text))).toEqual({ config, warning: null });
  });

  it('leaves the time zone of Slurm to the deployment, and writes it back', () => {
    const { config: deployed } = validateConfig({ slurm: { timeZone: 'Europe/Paris' } });
    // Settings has no field for it: a stored value is not one it wrote.
    const slurm = { partitionsCardsMax: 6, timeZone: 'Asia/Tokyo' };
    const config = applyOverrides(deployed, { slurm } as never);
    expect(config.slurm).toEqual({ ...deployed.slurm, partitionsCardsMax: 6 });
    expect(applyOverrides(DEFAULT_CONFIG, { slurm } as never).slurm.timeZone).toBeNull();
    const written = JSON.parse(configFile(config));
    expect(written.slurm.timeZone).toBe('Europe/Paris');
    expect(validateConfig(written)).toEqual({ config, warning: null });
    // One that is not set is written too: over a deployed zone, the file says so.
    expect(JSON.parse(configFile(DEFAULT_CONFIG)).slurm.timeZone).toBeNull();
  });

  it('a link that the admin emptied is no link, over a deployed one', () => {
    const links = { thanos: null, grafana: 'ftp://x' };
    const merged = applyOverrides(DEFAULT_CONFIG, { links });
    expect(merged.links).toEqual({ ...DEFAULT_CONFIG.links, thanos: null });
    expect(JSON.parse(configFile(merged)).links.thanos).toBe('');
  });

  describe('over a configuration whose links are not set', () => {
    it('a link that is not set stays so, whatever is wrong in the overrides', () => {
      expect(applyOverrides(LIVE_DEFAULTS, {})).toEqual(LIVE_DEFAULTS);
      const links = {
        grafana: 'javascript:alert(1)',
        explore: '',
        prometheus: 'https://p.example',
      };
      const merged = applyOverrides(LIVE_DEFAULTS, { clusterName: '', links });
      expect(merged).toEqual({
        ...LIVE_DEFAULTS,
        links: { ...LIVE_DEFAULTS.links, prometheus: 'https://p.example' },
      });
    });

    it('configFile writes a link that is not set as the template does, and round-trips', () => {
      const written = JSON.parse(configFile(LIVE_DEFAULTS));
      expect(written.links.grafana).toBe('');
      expect(validateConfig(written, LIVE_DEFAULTS)).toEqual({
        config: LIVE_DEFAULTS,
        warning: null,
      });
    });
  });

  it('saves, loads and clears the overrides', () => {
    saveOverrides({ clusterName: 'orion' });
    expect(loadOverrides()).toEqual({ clusterName: 'orion' });
    clearOverrides();
    expect(loadOverrides()).toEqual({});
  });

  it('loadOverrides survives a throwing localStorage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadOverrides()).toEqual({});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => saveOverrides({ clusterName: 'x' })).not.toThrow();
    expect(() => clearOverrides()).not.toThrow();
  });

  it('a stored config without kpis applies as before', () => {
    localStorage.setItem('bbui.config', JSON.stringify({ clusterName: 'orion' }));
    const stored = loadOverrides();
    expect(stored).toEqual({ clusterName: 'orion' });
    expect(applyOverrides(DEFAULT_CONFIG, stored).kpis).toEqual(DEFAULT_CONFIG.kpis);
  });

  it('a stored kpis expression overrides the deployed one, and the others stay', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      kpis: { ...DEFAULT_CONFIG.kpis, clusterPower: 'sum(deployed_watts)' },
    };
    saveOverrides({ kpis: { cpuAllocated: 'avg(cpu_busy)' } });
    const merged = applyOverrides(deployed, loadOverrides());
    expect(merged.kpis).toEqual({
      cpuAllocated: 'avg(cpu_busy)',
      gpuAllocated: DEFAULT_CONFIG.kpis.gpuAllocated,
      clusterPower: 'sum(deployed_watts)',
      jobsRunning: DEFAULT_CONFIG.kpis.jobsRunning,
      jobsPending: DEFAULT_CONFIG.kpis.jobsPending,
      storageUsed: DEFAULT_CONFIG.kpis.storageUsed,
      storageFree: DEFAULT_CONFIG.kpis.storageFree,
    });
  });

  it('an invalid stored expression keeps the deployed one', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      kpis: { ...DEFAULT_CONFIG.kpis, gpuAllocated: 'sum(deployed_gpu)' },
    };
    const merged = applyOverrides(deployed, {
      kpis: { gpuAllocated: '  ', cpuAllocated: 'x'.repeat(1001) },
    });
    expect(merged.kpis).toEqual(deployed.kpis);
  });

  it('configFile of a site without the storage reads again without it, over any defaults', () => {
    const text = configFile(LIVE_DEFAULTS);
    for (const base of [LIVE_DEFAULTS, DEFAULT_CONFIG]) {
      const { config, warning } = validateConfig(JSON.parse(text), base);
      expect(config.kpis).toEqual(LIVE_DEFAULTS.kpis);
      expect(warning).toBeNull();
    }
  });

  it('configFile writes kpis, and round-trips with no warning', () => {
    const config = applyOverrides(DEFAULT_CONFIG, { kpis: { clusterPower: 'sum(p{a="b"})' } });
    const text = configFile(config);
    expect(JSON.parse(text).kpis).toEqual(config.kpis);
    expect(validateConfig(JSON.parse(text))).toEqual({ config, warning: null });
  });

  it('configFile writes the matchers of alerts.hostDown as text, and round-trips with no warning', () => {
    const hostDown = String.raw`alertname=~"Host\"Down\"|Node\\.Down", job!="a\nb"`;
    const { config: deployed } = validateConfig({ alerts: { hostDown } });
    // Settings does not change it: the overrides leave the deployed value alone.
    const config = applyOverrides(deployed, { clusterName: 'orion' });
    expect(config.alerts).toEqual(deployed.alerts);
    const written = JSON.parse(configFile(config));
    expect(written.alerts).toEqual({ hostDown, clusterWide: [], groupBy: 'name' });
    expect(validateConfig(written)).toEqual({ config, warning: null });
    expect(JSON.parse(configFile(DEFAULT_CONFIG)).alerts).toEqual({
      hostDown: 'alertname="NodeDown"',
      clusterWide: [],
      groupBy: 'name',
    });
  });

  it('leaves the host and alert rules of the deployment alone, and writes them back', () => {
    const rules = {
      hosts: {
        verdictColor: 'risk',
        labels: ['nodename'],
        bmcName: 'bmc-{host}',
        rackPrefix: ['bay'],
        islandPrefix: [],
      },
      alerts: {
        hostDown: 'alertname="HostGone"',
        ignore: String.raw`alertname=~"Watch\\.dog|\"x\""`,
        clusterWide: ['SlurmJobsPendingHigh'],
        groupBy: 'cause',
      },
    };
    const { config: deployed } = validateConfig(rules);
    // Settings has no field for them: a stored value is not one it wrote.
    const stored = { verdictColor: 'worst', labels: ['x'], bmcName: 'x-{host}' } as const;
    const config = applyOverrides(deployed, { hosts: stored } as never);
    expect(config.hosts).toEqual({ ...deployed.hosts, verdictColor: 'worst' });
    expect(config.alerts).toEqual(deployed.alerts);
    const written = JSON.parse(configFile(config));
    expect(written.hosts).toEqual({ ...rules.hosts, verdictColor: 'worst' });
    expect(written.alerts).toEqual(rules.alerts);
    expect(validateConfig(written)).toEqual({ config, warning: null });
  });

  it('takes how the alerts are grouped, beside the rules of the deployment', () => {
    const { config: deployed } = validateConfig({
      alerts: { hostDown: 'alertname="HostGone"', groupBy: 'name' },
    });
    const config = applyOverrides(deployed, { alerts: { groupBy: 'cause' } });
    expect(config.alerts).toEqual({ ...deployed.alerts, groupBy: 'cause' });
    // A value that is wrong leaves the deployed one.
    const wrong = { alerts: { groupBy: 'rack', hostDown: 'x="y"' } } as never;
    expect(applyOverrides(config, wrong).alerts).toEqual(config.alerts);
  });

  it('leaves the logs of the deployment alone, and writes them back', () => {
    const logs = {
      selector: '{job="syslog", site="a\\"b"}',
      labels: { host: 'hostname', unit: 'unit', level: 'severity', group: 'fn' },
      datasource: 'my-loki',
    };
    const { config: deployed } = validateConfig({ logs });
    // Settings has no field for them: a stored value is not one it wrote.
    const config = applyOverrides(deployed, { logs: { datasource: 'x' } } as never);
    expect(config.logs).toEqual(deployed.logs);
    const written = JSON.parse(configFile(config));
    expect(written.logs).toEqual(logs);
    expect(validateConfig(written)).toEqual({ config, warning: null });
    // None is written as such: over a deployed value, the file says so.
    const none = JSON.parse(configFile(LIVE_DEFAULTS));
    expect(none.logs).toMatchObject({ labels: { group: null }, datasource: null });
    expect(validateConfig(none, LIVE_DEFAULTS).config.logs).toEqual(LIVE_DEFAULTS.logs);
  });

  describe('of the Overview', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      overview: {
        downRedPercent: 10,
        downRedRack: false,
        tilesLook: 'rings' as const,
        cpuGpuTile: false,
        tilesColor: 'alerts' as const,
        needsRows: 5 as const,
        serviceJobs: {
          supervision: null,
          alertmanager: 'am',
          prometheus: 'prom',
          loki: 'loki',
        },
        serviceHosts: 'adm[1-2]',
        map: false,
        widgets: [['happened'], ['load']] as const,
        forms: { queue: 'reasons' as const, plans: 'list' as const, storage: 'curves' as const },
      },
    };

    it('overrides one value, and the other stays the deployed one', () => {
      saveOverrides({ overview: { downRedPercent: 20 } });
      expect(applyOverrides(deployed, loadOverrides()).overview).toEqual({
        ...deployed.overview,
        downRedPercent: 20,
      });
    });

    it.each([
      { downRedPercent: 0 },
      { downRedRack: 'maybe' },
      { tilesLook: 'donut' },
      { needsRows: 6 },
      { map: 'maybe' },
      { widgets: ['load'] },
      { tilesColor: 'red' },
      // The key of before, tried in Settings: the site's value holds.
      { alertsRed: false },
      'red',
    ])('keeps the deployed values for a stored %j', (overview) => {
      localStorage.setItem('bbui.config', JSON.stringify({ overview }));
      expect(applyOverrides(deployed, loadOverrides()).overview).toEqual(deployed.overview);
    });

    it('is in the file to download, and reads back with no warning', () => {
      const text = configFile(deployed);
      expect(validateConfig(JSON.parse(text))).toMatchObject({
        config: { overview: deployed.overview },
        warning: null,
      });
    });
  });

  describe('of the cluster map', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      maps: { layout: 'bars' as const, hostsMax: 20, marksMax: 500 },
    };

    it('overrides one value, and the others stay the deployed ones', () => {
      saveOverrides({ maps: { layout: 'racks' } });
      expect(applyOverrides(deployed, loadOverrides()).maps).toEqual({
        ...deployed.maps,
        layout: 'racks',
      });
    });

    it.each([{ layout: 'rings' }, { hostsMax: 201 }, { marksMax: 99 }, 'bars'])(
      'keeps the deployed values for a stored %j',
      (maps) => {
        localStorage.setItem('bbui.config', JSON.stringify({ maps }));
        expect(applyOverrides(deployed, loadOverrides()).maps).toEqual(deployed.maps);
      }
    );

    it('is in the file to download, and reads back with no warning', () => {
      expect(validateConfig(JSON.parse(configFile(deployed)))).toMatchObject({
        config: { maps: deployed.maps },
        warning: null,
      });
    });
  });

  it('a stored operations value overrides the deployed one, and the others stay', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      operations: { ...DEFAULT_CONFIG.operations, noUpdateMin: 300 },
    };
    saveOverrides({ operations: { stormWindowMin: 12 } });
    expect(applyOverrides(deployed, loadOverrides()).operations).toEqual({
      ...DEFAULT_CONFIG.operations,
      stormWindowMin: 12,
      noUpdateMin: 300,
    });
  });

  it('an invalid operations override keeps the deployed value', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      operations: { ...DEFAULT_CONFIG.operations, stormRackPercent: 80 },
    };
    const merged = applyOverrides(deployed, {
      operations: { stormRackPercent: 100, stormWindowMin: 0, noUpdateMin: 45 },
    });
    expect(merged.operations).toEqual({ ...deployed.operations, noUpdateMin: 45 });
  });

  it('an amber age at or above the deployed red one keeps the deployed pair', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      operations: { ...DEFAULT_CONFIG.operations, ageAmberMin: 20, ageRedMin: 90 },
    };
    const merged = applyOverrides(deployed, { operations: { ageAmberMin: 200 } });
    expect(merged.operations.ageAmberMin).toBe(20);
    expect(merged.operations.ageRedMin).toBe(90);
  });

  it('configFile writes operations, and round-trips with no warning', () => {
    const config = applyOverrides(DEFAULT_CONFIG, { operations: { ageRedMin: 240 } });
    const text = configFile(config);
    expect(JSON.parse(text).operations).toEqual(config.operations);
    expect(validateConfig(JSON.parse(text))).toEqual({ config, warning: null });
  });

  it('an override replaces the deployed nodeMapStyle whole', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      nodeMapStyle: {
        preset: 'colorblind' as const,
        states: {
          slurm: {
            mix: { intent: 'pink' as const, fill: 'half' as const, shape: 'circle' as const },
          },
        },
      },
    };
    const override = { preset: 'shapes' as const, states: {} };
    expect(applyOverrides(deployed, { nodeMapStyle: override }).nodeMapStyle).toEqual(override);
  });

  it('a bad nodeMapStyle override is repaired part by part, never thrown', () => {
    const bad = {
      preset: 'nope',
      states: { slurm: { mix: { intent: 'pink', fill: 'zigzag', shape: 'circle' } } },
    };
    const merged = applyOverrides(DEFAULT_CONFIG, { nodeMapStyle: bad } as never);
    expect(merged.nodeMapStyle).toEqual({
      preset: 'bluebanquise',
      states: { slurm: { mix: { intent: 'pink', fill: 'half', shape: 'circle' } } },
    });
  });

  it('loadOverrides keeps nodeMapStyle', () => {
    const style = { preset: 'contrast', states: {} };
    localStorage.setItem('bbui.config', JSON.stringify({ nodeMapStyle: style }));
    expect(loadOverrides().nodeMapStyle).toEqual(style);
  });

  it('configFile writes nodeMapStyle with its edits only', () => {
    const style = {
      preset: 'colorblind' as const,
      states: {
        slurm: {
          mix: { intent: 'pink' as const, fill: 'half' as const, shape: 'circle' as const },
        },
      },
    };
    const config = applyOverrides(DEFAULT_CONFIG, { nodeMapStyle: style });
    const written = JSON.parse(configFile(config));
    expect(written.nodeMapStyle).toEqual(style);
    expect(validateConfig(written)).toEqual({ config, warning: null });
  });

  describe('customLinks overrides', () => {
    beforeEach(() => localStorage.clear());

    const wiki = { name: 'Wiki', url: 'https://wiki.example.org', operatorsOnly: true };
    const deployed = {
      ...DEFAULT_CONFIG,
      customLinks: [{ name: 'Deployed', url: 'https://d.example' }],
    };

    it('round-trips through saveOverrides and loadOverrides', () => {
      saveOverrides({ customLinks: [wiki] });
      expect(loadOverrides().customLinks).toEqual([wiki]);
    });

    it('loadOverrides drops customLinks that is not a list', () => {
      localStorage.setItem('bbui.config', JSON.stringify({ customLinks: 'x' }));
      expect(loadOverrides().customLinks).toBeUndefined();
    });

    it('a customLinks that is not a list leaves the other overrides as they are', () => {
      const others = { clusterName: 'orion', hosts: { verdictColor: 'worst' } } as const;
      localStorage.setItem('bbui.config', JSON.stringify({ ...others, customLinks: 'x' }));
      const loaded = loadOverrides();
      expect(loaded).toEqual(others);
      const config = applyOverrides(deployed, loaded);
      expect(config.clusterName).toBe('orion');
      expect(config.hosts.verdictColor).toBe('worst');
      expect(config.customLinks).toEqual(deployed.customLinks);
    });

    it('a valid override replaces the deployed list, an empty one clears it', () => {
      expect(applyOverrides(deployed, { customLinks: [wiki] }).customLinks).toEqual([wiki]);
      expect(applyOverrides(deployed, { customLinks: [] }).customLinks).toEqual([]);
    });

    it('no override keeps the deployed list', () => {
      expect(applyOverrides(deployed, {}).customLinks).toEqual(deployed.customLinks);
    });

    it(`a list of ${CUSTOM_LINKS_MAX + 1} valid links falls back to the deployed list`, () => {
      const many = Array.from({ length: CUSTOM_LINKS_MAX + 1 }, (_, i) => ({
        name: `Link ${i}`,
        url: `https://l${i}.example`,
      }));
      expect(applyOverrides(deployed, { customLinks: many.slice(0, -1) }).customLinks).toEqual(
        many.slice(0, -1)
      );
      expect(applyOverrides(deployed, { customLinks: many }).customLinks).toEqual(
        deployed.customLinks
      );
    });

    it('a list with an invalid item falls back to the deployed list', () => {
      const bad = { name: 'Bad', url: 'ftp://x' };
      expect(applyOverrides(deployed, { customLinks: [wiki, bad] }).customLinks).toEqual(
        deployed.customLinks
      );
    });

    it('an override item with an unknown key (operatorOnly) never replaces the deployed list', () => {
      const typo = { name: 'Typo', url: 'https://t.example', operatorOnly: true };
      expect(applyOverrides(deployed, { customLinks: [typo] }).customLinks).toEqual(
        deployed.customLinks
      );
    });

    it('an override with operatorsOnly "yes" keeps the deployed list', () => {
      const yes = { name: 'Yes', url: 'https://y.example', operatorsOnly: 'yes' };
      const links = [yes] as unknown as Parameters<typeof applyOverrides>[1]['customLinks'];
      expect(applyOverrides(deployed, { customLinks: links }).customLinks).toEqual(
        deployed.customLinks
      );
    });

    it.each([[''], ['   '], ['x'.repeat(41)]])(
      'an override with the name %j keeps the deployed list',
      (name) => {
        expect(
          applyOverrides(deployed, { customLinks: [{ name, url: 'https://n.example' }] })
            .customLinks
        ).toEqual(deployed.customLinks);
      }
    );

    it('an override with javascript:alert(1) never replaces the deployed list', () => {
      const evil = { name: 'Evil', url: 'javascript:alert(1)' };
      expect(applyOverrides(deployed, { customLinks: [evil] }).customLinks).toEqual(
        deployed.customLinks
      );
    });

    it('configFile writes customLinks after links, and round-trips with no warning', () => {
      const config = applyOverrides(DEFAULT_CONFIG, { customLinks: [wiki] });
      const text = configFile(config);
      const written = JSON.parse(text);
      expect(written.customLinks).toEqual([wiki]);
      expect(Object.keys(written).indexOf('customLinks')).toBe(
        Object.keys(written).indexOf('links') + 1
      );
      expect(validateConfig(written)).toEqual({ config, warning: null });
    });
  });

  describe('hosts.verdictColor', () => {
    it('an override applies', () => {
      const merged = applyOverrides(DEFAULT_CONFIG, { hosts: { verdictColor: 'worst' } });
      expect(merged.hosts).toEqual({ ...DEFAULT_CONFIG.hosts, verdictColor: 'worst' });
    });

    it('an invalid override keeps the deployed value', () => {
      const deployed = {
        ...DEFAULT_CONFIG,
        hosts: { ...DEFAULT_CONFIG.hosts, verdictColor: 'amber' as const },
      };
      const merged = applyOverrides(deployed, { hosts: { verdictColor: 'red' as never } });
      expect(merged.hosts.verdictColor).toBe('amber');
    });

    it('configFile writes it, and round-trips with no warning', () => {
      const config = applyOverrides(DEFAULT_CONFIG, { hosts: { verdictColor: 'worst' } });
      const text = configFile(config);
      expect(JSON.parse(text).hosts).toEqual({ ...DEFAULT_CONFIG.hosts, verdictColor: 'worst' });
      expect(validateConfig(JSON.parse(text))).toEqual({ config, warning: null });
    });

    it('is read back from storage', () => {
      saveOverrides({ hosts: { verdictColor: 'amber' } });
      expect(loadOverrides()).toEqual({ hosts: { verdictColor: 'amber' } });
    });
  });
});
