import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CONFIG,
  DEFAULT_OPERATIONS,
  LIVE_DEFAULTS,
  TILES_LOOKS,
  WIKI,
  loadConfig,
  validateConfig,
} from './config';
import { DEFAULT_NODE_MAP_STYLE } from './components/nodeMapStyle';
import { formatMatchers } from './data/matchers';

const respond = (body: string, init: { status?: number; type?: string } = {}) =>
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(body, {
        status: init.status ?? 200,
        headers: { 'Content-Type': init.type ?? 'application/json' },
      })
    )
  );

describe('loadConfig', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches config.json under the base path', async () => {
    respond('{}');
    await loadConfig('/webui/bbui/');
    expect(fetch).toHaveBeenCalledWith('/webui/bbui/config.json');
  });

  it('invalid JSON gives defaults and a warning', async () => {
    respond('{');
    const { config, warning } = await loadConfig();
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(warning).toMatch(/config\.json/);
  });

  it('a non-http link is rejected with a warning', async () => {
    respond(JSON.stringify({ clusterName: 'hpc', links: { grafana: 'javascript:alert(1)' } }));
    const { config, warning } = await loadConfig();
    expect(config.links.grafana).toBe(DEFAULT_CONFIG.links.grafana);
    expect(config.clusterName).toBe('hpc');
    expect(warning).toMatch(/grafana/);
  });

  it('a missing file gives defaults and no warning', async () => {
    respond('Not found', { status: 404, type: 'text/plain' });
    expect(await loadConfig()).toEqual({ config: DEFAULT_CONFIG, warning: null });
  });

  it('an HTML fallback gives defaults and no warning', async () => {
    respond('<!doctype html><html></html>', { type: 'text/html' });
    expect(await loadConfig()).toEqual({ config: DEFAULT_CONFIG, warning: null });
  });

  it('a valid file overrides the defaults', async () => {
    respond(
      JSON.stringify({ clusterName: 'hpc', links: { explore: 'https://logs.example/explore' } })
    );
    const { config, warning } = await loadConfig();
    expect(config.clusterName).toBe('hpc');
    expect(config.links.explore).toBe('https://logs.example/explore');
    expect(config.links.prometheus).toBe(DEFAULT_CONFIG.links.prometheus);
    expect(warning).toBeNull();
  });

  it('reads the Thanos link, http://mg1:10902 (Thanos Query) by default', async () => {
    expect(DEFAULT_CONFIG.links.thanos).toBe('http://mg1:10902');
    respond(JSON.stringify({ links: { thanos: 'https://thanos.example' } }));
    expect((await loadConfig()).config.links.thanos).toBe('https://thanos.example');
  });

  it.each([
    [undefined, WIKI],
    ['', WIKI],
    ['none', null],
    ['https://docs.example/bbui', 'https://docs.example/bbui/'],
    ['https://docs.example/bbui/', 'https://docs.example/bbui/'],
    [' https://docs.example ', 'https://docs.example/'],
  ])('reads %j as the address of the wiki', (wikiUrl, expected) =>
    expect(validateConfig({ wikiUrl }, LIVE_DEFAULTS)).toEqual({
      config: { ...LIVE_DEFAULTS, wikiUrl: expected },
      warning: null,
    })
  );

  it.each(['docs.example', 'javascript:alert(1)', 'https://docs.example/?p=1', '/bbui#top', null])(
    'refuses %j as the address of the wiki, and keeps the public one',
    (wikiUrl) => {
      const { config, warning } = validateConfig({ wikiUrl });
      expect(config.wikiUrl).toBe(WIKI);
      expect(warning).toContain('wikiUrl must be an http(s) URL with no ? nor #, or none');
    }
  );

  describe('slurm', () => {
    it('defaults to auto with 4 cards when the key is absent, with no warning', async () => {
      expect(DEFAULT_CONFIG.slurm).toEqual({
        partitionsLayout: 'auto',
        partitionsCardsMax: 4,
        timeZone: null,
        outOfProduction: 'auto',
        nodesLayout: 'auto',
      });
      respond(JSON.stringify({ clusterName: 'hpc' }));
      expect(await loadConfig()).toEqual({
        config: { ...DEFAULT_CONFIG, clusterName: 'hpc' },
        warning: null,
      });
    });

    it('reads the layout and the card limit, as a string of digits or as a number', async () => {
      respond(JSON.stringify({ slurm: { partitionsLayout: 'table', partitionsCardsMax: '6' } }));
      expect((await loadConfig()).config.slurm).toEqual({
        partitionsLayout: 'table',
        partitionsCardsMax: 6,
        timeZone: null,
        outOfProduction: 'auto',
        nodesLayout: 'auto',
      });
      respond(JSON.stringify({ slurm: { partitionsLayout: 'cards', partitionsCardsMax: 6 } }));
      const { config, warning } = await loadConfig();
      expect(config.slurm).toMatchObject({ partitionsLayout: 'cards', partitionsCardsMax: 6 });
      expect(warning).toBeNull();
    });

    it('an unknown layout gives the default layout and a warning naming the key', async () => {
      respond(JSON.stringify({ slurm: { partitionsLayout: 'grid', partitionsCardsMax: 6 } }));
      const { config, warning } = await loadConfig();
      expect(config.slurm).toMatchObject({ partitionsLayout: 'auto', partitionsCardsMax: 6 });
      expect(warning).toMatch(/slurm\.partitionsLayout/);
    });

    it.each(['auto', 'node', 'reason'] as const)(
      'lists the nodes out of production by %s',
      (outOfProduction) => {
        const { config, warning } = validateConfig({ slurm: { outOfProduction } });
        expect(config.slurm).toEqual({ ...DEFAULT_CONFIG.slurm, outOfProduction });
        expect(warning).toBeNull();
      }
    );

    it.each(['nodes', 'Reason', 1, null])('refuses %j for that list', (outOfProduction) => {
      const { config, warning } = validateConfig({ slurm: { outOfProduction } });
      expect(config.slurm.outOfProduction).toBe('auto');
      expect(warning).toBe(
        'config.json has invalid values (slurm.outOfProduction must be auto, node or reason): the defaults are used for them.'
      );
    });

    it.each(['auto', 'table', 'tiles', 'map'] as const)(
      'starts the nodes of a small cluster as %s',
      (nodesLayout) => {
        const { config, warning } = validateConfig({ slurm: { nodesLayout } });
        expect(config.slurm).toEqual({ ...DEFAULT_CONFIG.slurm, nodesLayout });
        expect(warning).toBeNull();
      }
    );

    it.each(['cards', 'Table', 1, null])('refuses %j for those nodes', (nodesLayout) => {
      const { config, warning } = validateConfig({ slurm: { nodesLayout } });
      expect(config.slurm.nodesLayout).toBe('auto');
      expect(warning).toBe(
        'config.json has invalid values (slurm.nodesLayout must be auto, table, tiles or map): the defaults are used for them.'
      );
    });

    it.each([0, -1, 'x', ' ', '2.5', 1.5])(
      'a card limit of %j gives the default limit and a warning naming the key',
      async (bad) => {
        respond(JSON.stringify({ slurm: { partitionsLayout: 'table', partitionsCardsMax: bad } }));
        const { config, warning } = await loadConfig();
        expect(config.slurm).toMatchObject({ partitionsLayout: 'table', partitionsCardsMax: 4 });
        expect(warning).toMatch(/slurm\.partitionsCardsMax/);
      }
    );

    it.each([
      ['a zone', 'Europe/Paris', 'Europe/Paris'],
      ['null', null, null],
      ['an empty string', '', null],
    ])('takes %s as the time zone of Slurm', (_, timeZone, expected) => {
      const { config, warning } = validateConfig({ slurm: { timeZone } });
      expect(config.slurm.timeZone).toBe(expected);
      expect(warning).toBeNull();
    });

    it.each(['Paris', 'Europe/Atlantis', 2, true])(
      'refuses %j as a time zone, and keeps the deployed one',
      (timeZone) => {
        const base = {
          ...DEFAULT_CONFIG,
          slurm: { ...DEFAULT_CONFIG.slurm, timeZone: 'Asia/Tokyo' },
        };
        const { config, warning } = validateConfig({ slurm: { timeZone } }, base);
        expect(config.slurm.timeZone).toBe('Asia/Tokyo');
        expect(warning).toBe(
          'config.json has invalid values (slurm.timeZone must be a time zone, such as Europe/Paris): the defaults are used for them.'
        );
      }
    );

    it('null over a zone takes it away', () => {
      const base = {
        ...DEFAULT_CONFIG,
        slurm: { ...DEFAULT_CONFIG.slurm, timeZone: 'Asia/Tokyo' },
      };
      expect(validateConfig({ slurm: { timeZone: null } }, base).config.slurm.timeZone).toBeNull();
    });

    it('a slurm value that is not an object gives the defaults and a warning', async () => {
      respond(JSON.stringify({ slurm: 'table' }));
      const { config, warning } = await loadConfig();
      expect(config.slurm).toEqual(DEFAULT_CONFIG.slurm);
      expect(warning).toMatch(/slurm/);
    });
  });

  describe('kpis', () => {
    it('are the default expressions when the key is absent, with no warning', async () => {
      expect(DEFAULT_CONFIG.kpis).toEqual({
        cpuAllocated: 'sum(slurm_cpus_alloc) / sum(slurm_cpus_total)',
        gpuAllocated: 'sum(slurm_gpus_alloc) / sum(slurm_gpus_total)',
        clusterPower: 'sum(ipmi_dcmi_power_consumption_watts)',
        jobsRunning: 'sum(slurm_jobs_running)',
        jobsPending: 'sum(slurm_jobs_pending)',
        storageUsed: expect.stringMatching(/^max by \(mountpoint\)/) as string,
        storageFree: expect.stringMatching(/^min by \(mountpoint\)/) as string,
      });
      respond(JSON.stringify({ clusterName: 'hpc' }));
      const { config, warning } = await loadConfig();
      expect(config.kpis).toEqual(DEFAULT_CONFIG.kpis);
      expect(warning).toBeNull();
    });

    it('keeps a valid expression, trimmed, and the defaults of the others', async () => {
      respond(JSON.stringify({ kpis: { gpuAllocated: '  avg(gpu_util{job="dcgm"})  ' } }));
      const { config, warning } = await loadConfig();
      expect(config.kpis).toEqual({
        ...DEFAULT_CONFIG.kpis,
        gpuAllocated: 'avg(gpu_util{job="dcgm"})',
      });
      expect(warning).toBeNull();
    });

    it.each([
      ['""', ''],
      ['spaces', '   '],
      ['a number', 7],
      ['1001 characters', 'x'.repeat(1001)],
    ])(
      'an expression that is %s gives the default and a warning naming the key',
      async (_name, bad) => {
        respond(JSON.stringify({ kpis: { gpuAllocated: bad, clusterPower: 'sum(p)' } }));
        const { config, warning } = await loadConfig();
        expect(config.kpis).toEqual({ ...DEFAULT_CONFIG.kpis, clusterPower: 'sum(p)' });
        expect(warning).toMatch(/kpis\.gpuAllocated/);
      }
    );

    it('have no storage on a live site until it writes one, and none for null or an empty text', async () => {
      expect(LIVE_DEFAULTS.kpis).toMatchObject({ storageUsed: null, storageFree: null });
      const { config, warning } = validateConfig(
        { kpis: { storageUsed: ' site_used ', storageFree: 'site_free' } },
        LIVE_DEFAULTS
      );
      expect(config.kpis).toMatchObject({ storageUsed: 'site_used', storageFree: 'site_free' });
      expect(warning).toBeNull();
      for (const none of [null, '', '  ']) {
        const read = validateConfig({ kpis: { storageUsed: none } });
        expect(read.config.kpis.storageUsed).toBeNull();
        expect(read.warning).toBeNull();
      }
    });

    it.each([7, 'x'.repeat(1001)])('a storage expression of %j is a fault', (bad) => {
      const { config, warning } = validateConfig({ kpis: { storageFree: bad } }, LIVE_DEFAULTS);
      expect(config.kpis.storageFree).toBeNull();
      expect(warning).toMatch(
        /kpis\.storageFree must be a string of at most 1000 characters, or null/
      );
    });

    it('keeps an expression of 1000 characters', async () => {
      respond(JSON.stringify({ kpis: { cpuAllocated: 'x'.repeat(1000) } }));
      expect((await loadConfig()).config.kpis.cpuAllocated).toHaveLength(1000);
    });

    it('a kpis of null is read as absent, like slurm and links: the defaults, no warning', async () => {
      respond(JSON.stringify({ kpis: null, slurm: null, links: null }));
      const { config, warning } = await loadConfig();
      expect(config).toEqual(DEFAULT_CONFIG);
      expect(warning).toBeNull();
    });

    it('a kpis value that is not an object gives the defaults and a warning', async () => {
      respond(JSON.stringify({ kpis: 'sum(x)' }));
      const { config, warning } = await loadConfig();
      expect(config.kpis).toEqual(DEFAULT_CONFIG.kpis);
      expect(warning).toMatch(/kpis/);
    });
  });

  describe('alerts', () => {
    it('hostDown is alertname="NodeDown" by default, on a live site too', async () => {
      const nodeDown = [{ name: 'alertname', op: '=', value: 'NodeDown' }];
      expect(DEFAULT_CONFIG.alerts.hostDown).toEqual(nodeDown);
      expect(LIVE_DEFAULTS.alerts.hostDown).toEqual(nodeDown);
      respond(JSON.stringify({ alerts: null }));
      expect(await loadConfig()).toEqual({ config: DEFAULT_CONFIG, warning: null });
    });

    it('reads the matchers of hostDown', () => {
      const { config, warning } = validateConfig({
        alerts: { hostDown: 'alertname=~"HostInstanceDown|DemoHostDown", job=~".+_node_exporter"' },
      });
      expect(config.alerts.hostDown).toEqual([
        { name: 'alertname', op: '=~', value: 'HostInstanceDown|DemoHostDown' },
        { name: 'job', op: '=~', value: '.+_node_exporter' },
      ]);
      expect(warning).toBeNull();
    });

    it.each([
      ['a name alone', 'nope'],
      ['the empty string', ''],
      ['a regex that does not compile', 'alertname=~"("'],
      ['a list', [{ name: 'alertname', op: '=', value: 'NodeDown' }]],
    ])(
      'a hostDown that is %s gives the default and a warning naming the key',
      (_name, hostDown) => {
        const { config, warning } = validateConfig({ alerts: { hostDown } });
        expect(config.alerts).toEqual(DEFAULT_CONFIG.alerts);
        expect(warning).toBe(
          'config.json has invalid values (alerts.hostDown must be Prometheus matchers, such as alertname="NodeDown"): the defaults are used for them.'
        );
      }
    );

    it('an alerts value that is not an object gives the defaults and a warning', () => {
      const { config, warning } = validateConfig({ alerts: 'alertname="NodeDown"' });
      expect(config.alerts).toEqual(DEFAULT_CONFIG.alerts);
      expect(warning).toMatch(/alerts must be an object/);
    });

    it('warns on an unknown key under alerts, and keeps the known value', () => {
      const { config, warning } = validateConfig({
        alerts: { hostdown: 'alertname="X"', hostDown: 'alertname="Y"' },
      });
      expect(config.alerts.hostDown).toEqual([{ name: 'alertname', op: '=', value: 'Y' }]);
      expect(warning).toBe('config.json has unknown keys (alerts.hostdown): they are ignored.');
    });

    it('ignores no alert and takes none for the whole cluster by default, on a live site too', () => {
      expect(DEFAULT_CONFIG.alerts).toMatchObject({ ignore: null, clusterWide: [] });
      expect(LIVE_DEFAULTS.alerts).toEqual(DEFAULT_CONFIG.alerts);
    });

    it('reads the matchers of ignore and the names of clusterWide', () => {
      const clusterWide = ['SlurmJobsPendingHigh', 'SlurmNoGPUsAvailable'];
      const { config, warning } = validateConfig({
        alerts: { ignore: 'alertname="Watchdog", severity!="critical"', clusterWide },
      });
      expect(config.alerts).toEqual({
        ...DEFAULT_CONFIG.alerts,
        ignore: [
          { name: 'alertname', op: '=', value: 'Watchdog' },
          { name: 'severity', op: '!=', value: 'critical' },
        ],
        clusterWide,
      });
      expect(warning).toBeNull();
    });

    it.each([['nope'], [''], ['alertname=~"("'], [null], [['Watchdog']]])(
      'an ignore that is %j gives the default and a warning naming the key',
      (ignore) => {
        const { config, warning } = validateConfig({ alerts: { ignore } });
        expect(config.alerts).toEqual(DEFAULT_CONFIG.alerts);
        expect(warning).toBe(
          'config.json has invalid values (alerts.ignore must be Prometheus matchers, such as alertname="Watchdog"): the defaults are used for them.'
        );
      }
    );

    it('groups the alerts by name by default, and by cause when the site says so', () => {
      expect(DEFAULT_CONFIG.alerts.groupBy).toBe('name');
      const { config, warning } = validateConfig({ alerts: { groupBy: 'cause' } });
      expect(config.alerts).toEqual({ ...DEFAULT_CONFIG.alerts, groupBy: 'cause' });
      expect(warning).toBeNull();
    });

    it.each(['rack', 'Cause', '', 1, null])('refuses to group the alerts by %j', (groupBy) => {
      const { config, warning } = validateConfig({ alerts: { groupBy } });
      expect(config.alerts).toEqual(DEFAULT_CONFIG.alerts);
      expect(warning).toBe(
        'config.json has invalid values (alerts.groupBy must be name or cause): the defaults are used for them.'
      );
    });

    it.each([['SlurmJobsPendingHigh'], [['']], [['A', 1]], [null], [{}]])(
      'a clusterWide that is %j gives the default and a warning naming the key',
      (clusterWide) => {
        const { config, warning } = validateConfig({ alerts: { clusterWide } });
        expect(config.alerts).toEqual(DEFAULT_CONFIG.alerts);
        expect(warning).toBe(
          'config.json has invalid values (alerts.clusterWide must be a list of alert names): the defaults are used for them.'
        );
      }
    );
  });

  describe('overview', () => {
    const load = async (overview: unknown, mode: 'demo' | 'live' = 'demo') => {
      respond(JSON.stringify({ overview }));
      const { config, warning } = await loadConfig('/', mode);
      return { ...config.overview, warning };
    };
    const PERCENT = 'overview.downRedPercent must be a whole number from 1 to 100';
    const RACK = 'overview.downRedRack must be true or false';
    const invalid = (problem: string) =>
      `config.json has invalid values (${problem}): the defaults are used for them.`;

    it('is red from 5 % down and with a whole rack by default, on both modes', async () => {
      expect(DEFAULT_CONFIG.overview).toEqual({
        downRedPercent: 5,
        downRedRack: true,
        tilesLook: 'bars',
        cpuGpuTile: true,
        tilesColor: 'all',
        needsRows: 'auto',
        serviceJobs: {
          supervision: 'bluebanquise_supervision',
          alertmanager: 'alertmanager',
          prometheus: 'prometheus_master',
          loki: null,
        },
        serviceHosts: 'mg1',
        map: true,
        widgets: [['load', 'happened']],
        forms: { queue: 'partitions', plans: 'timeline', storage: 'bars' },
      });
      for (const mode of ['demo', 'live'] as const) {
        // The name of a host is of the demo's cluster.
        const serviceHosts = mode === 'demo' ? 'mg1' : null;
        const defaults = { ...DEFAULT_CONFIG.overview, serviceHosts, warning: null };
        expect(await load(undefined, mode)).toEqual(defaults);
        expect(await load({}, mode)).toEqual(defaults);
      }
    });

    it.each([
      [10, 10],
      ['10', 10],
      [1, 1],
      [100, 100],
    ])('takes %j for the percentage', async (downRedPercent, expected) => {
      expect(await load({ downRedPercent })).toEqual({
        ...DEFAULT_CONFIG.overview,
        downRedPercent: expected,
        warning: null,
      });
    });

    it.each([0, 101, 2.5, -1, '', null, '5 %'])(
      'refuses %j for the percentage, and keeps the other key',
      async (downRedPercent) => {
        expect(await load({ downRedPercent, downRedRack: false })).toEqual({
          ...DEFAULT_CONFIG.overview,
          downRedRack: false,
          warning: invalid(PERCENT),
        });
      }
    );

    it.each([
      [true, true],
      ['true', true],
      [false, false],
      ['false', false],
    ])('takes %j for the rack', async (downRedRack, expected) => {
      expect(await load({ downRedRack })).toEqual({
        ...DEFAULT_CONFIG.overview,
        downRedRack: expected,
        warning: null,
      });
    });

    it.each([0, 1, '', 'no', null])('refuses %j for the rack', async (downRedRack) => {
      expect(await load({ downRedPercent: 10, downRedRack })).toEqual({
        ...DEFAULT_CONFIG.overview,
        downRedPercent: 10,
        warning: invalid(RACK),
      });
    });

    it.each([
      ...TILES_LOOKS.map((tilesLook) => [{ tilesLook }, { tilesLook }]),
      [{ cpuGpuTile: false }, { cpuGpuTile: false }],
      [{ cpuGpuTile: 'false' }, { cpuGpuTile: false }],
      ...['none', 'alerts', 'all'].map((tilesColor) => [{ tilesColor }, { tilesColor }]),
      // The key of before: no color, or a red alerts tile.
      [{ alertsRed: false }, { tilesColor: 'none' }],
      [{ alertsRed: 'false' }, { tilesColor: 'none' }],
      [{ alertsRed: true }, { tilesColor: 'alerts' }],
      [{ alertsRed: 'true' }, { tilesColor: 'alerts' }],
      [{ alertsRed: false, tilesColor: 'all' }, { tilesColor: 'all' }],
      [{ alertsRed: true, tilesColor: 'none' }, { tilesColor: 'none' }],
      [{ needsRows: 5 }, { needsRows: 5 }],
      [{ needsRows: '5' }, { needsRows: 5 }],
      [{ needsRows: 10 }, { needsRows: 10 }],
      [{ needsRows: 'auto' }, { needsRows: 'auto' }],
      [{ map: false }, { map: false }],
      [{ map: 'false' }, { map: false }],
      [{ widgets: [['happened', 'load']] }, { widgets: [['happened', 'load']] }],
      [{ widgets: [['happened'], ['load']] }, { widgets: [['happened'], ['load']] }],
      [{ widgets: [] }, { widgets: [] }],
      [{ widgets: [['load'], ['queue']] }, { widgets: [['load'], ['queue']] }],
      [{ widgets: [['allocated', 'power']] }, { widgets: [['allocated', 'power']] }],
      [{ forms: {} }, {}],
      [
        { forms: { queue: 'reasons' } },
        { forms: { queue: 'reasons', plans: 'timeline', storage: 'bars' } },
      ],
    ] as [object, object][])('starts the page from %j', async (overview, expected) => {
      expect(await load(overview)).toEqual({
        ...DEFAULT_CONFIG.overview,
        ...expected,
        warning: null,
      });
    });

    it.each([
      ...['Bars', 'donut', 3, '', null].map((tilesLook) => [
        { tilesLook },
        'tilesLook must be bars, bars-compact, rings, rings-compact or mixed',
      ]),
      ...['no', '', null].map((cpuGpuTile) => [{ cpuGpuTile }, 'cpuGpuTile must be true or false']),
      ...[1, '', null].map((alertsRed) => [{ alertsRed }, 'alertsRed must be true or false']),
      ...['red', true, '', null].map((tilesColor) => [
        { tilesColor },
        'tilesColor must be none, alerts or all',
      ]),
      ...[6, 'ten', 'Auto', '', '05', 7.5, null].map((needsRows) => [
        { needsRows },
        'needsRows must be auto, 5 or 10',
      ]),
      ...['no', '', null].map((map) => [{ map }, 'map must be true or false']),
      ...['load', null, ['load'], [['load', 1]]].map((widgets) => [
        { widgets },
        'widgets must be a list of lines, each a list of names, such as [["load"], ["happened"]]',
      ]),
      ...['reasons', ['queue'], 3, null].map((forms) => [
        { forms },
        'forms must be an object, such as {"queue": "reasons"}',
      ]),
    ] as [object, string][])('refuses %j', async (overview, problem) => {
      expect(await load({ ...overview, downRedPercent: 10 })).toEqual({
        ...DEFAULT_CONFIG.overview,
        downRedPercent: 10,
        warning: invalid(`overview.${problem}`),
      });
    });

    describe('serviceJobs', () => {
      const { serviceJobs } = DEFAULT_CONFIG.overview;

      it.each([
        [{ loki: 'loki' }, { loki: 'loki' }],
        [{ loki: ' loki.main ' }, { loki: 'loki.main' }],
        [{ alertmanager: null }, { alertmanager: null }],
        [
          { prometheus: '', supervision: 'sup' },
          { prometheus: null, supervision: 'sup' },
        ],
        [{}, {}],
      ])('takes %j, and keeps the other jobs', async (jobs, expected) => {
        expect(await load({ serviceJobs: jobs })).toEqual({
          ...DEFAULT_CONFIG.overview,
          serviceJobs: { ...serviceJobs, ...expected },
          warning: null,
        });
      });

      it.each([3, true, ['loki'], {}])('refuses %j for a job', async (loki) => {
        expect(await load({ serviceJobs: { loki, prometheus: 'prom' } })).toEqual({
          ...DEFAULT_CONFIG.overview,
          serviceJobs: { ...serviceJobs, prometheus: 'prom' },
          warning: invalid(
            'overview.serviceJobs.loki must be the name of a scrape job of Prometheus, or null'
          ),
        });
      });

      it('refuses what is not an object, and names a service that has no job', async () => {
        expect(await load({ serviceJobs: 'loki' })).toEqual({
          ...DEFAULT_CONFIG.overview,
          warning: invalid('overview.serviceJobs must be an object'),
        });
        expect(await load({ serviceJobs: { slurm: 'slurm_exporter' } })).toEqual({
          ...DEFAULT_CONFIG.overview,
          warning: 'config.json has unknown keys (overview.serviceJobs.slurm): they are ignored.',
        });
      });
    });

    describe('serviceHosts', () => {
      it.each([
        ['mg[1-2]', 'mg[1-2]'],
        [' mg1,adm1 ', 'mg1,adm1'],
        ['mg[1-4]', 'mg[1-4]'],
        ['', null],
        [null, null],
      ])('takes %j', async (serviceHosts, expected) => {
        for (const mode of ['demo', 'live'] as const) {
          expect(await load({ serviceHosts }, mode)).toEqual({
            ...DEFAULT_CONFIG.overview,
            serviceHosts: expected,
            warning: null,
          });
        }
      });

      it.each([3, ['mg1'], 'mg[1-', 'mg[1-5]'])('refuses %j', async (serviceHosts) => {
        expect(await load({ serviceHosts })).toEqual({
          ...DEFAULT_CONFIG.overview,
          warning: invalid('overview.serviceHosts must be a node set of 4 hosts at most, or null'),
        });
      });
    });

    it('keeps the rest of the widgets when one is at fault, and says which', async () => {
      const widgets = [['load', 'disk'], ['map', 'load'], ['happened']];
      const faults =
        'faults in overview.widgets ("disk" is not a widget; "map" is not a widget, overview.map shows it or not; "load" is there twice): the rest stays.';
      for (const mode of ['demo', 'live'] as const) {
        expect(await load({ widgets }, mode)).toEqual({
          ...DEFAULT_CONFIG.overview,
          serviceHosts: mode === 'demo' ? 'mg1' : null,
          widgets: [['load'], ['happened']],
          warning: `config.json has ${faults}`,
        });
      }
      expect(await load({ widgets, map: 1, maps: {} })).toMatchObject({
        widgets: [['load'], ['happened']],
        warning: `${invalid('overview.map must be true or false')} It also has ${faults} It also has unknown keys (overview.maps): they are ignored.`,
      });
    });

    it('gives its first form to a widget whose form is at fault, and says so', async () => {
      const forms = { queue: 'pie', load: 'bars' };
      const faults = '"queue" is partitions or reasons, not "pie"; "load" has one form';
      for (const mode of ['demo', 'live'] as const) {
        expect(await load({ forms }, mode)).toEqual({
          ...DEFAULT_CONFIG.overview,
          serviceHosts: mode === 'demo' ? 'mg1' : null,
          warning: `config.json has faults in overview.forms (${faults}): the rest stays.`,
        });
      }
      // Said once, with those of the lines.
      expect(await load({ widgets: [['disk', 'queue']], forms, form: {} })).toEqual({
        ...DEFAULT_CONFIG.overview,
        widgets: [['queue']],
        warning: `config.json has faults in overview.widgets ("disk" is not a widget) and overview.forms (${faults}): the rest stays. It also has unknown keys (overview.form): they are ignored.`,
      });
    });

    it('refuses what is not an object, and names an unknown key', async () => {
      expect(await load(5)).toMatchObject({
        downRedPercent: 5,
        warning: invalid('overview must be an object'),
      });
      expect(await load({ redPercent: 10 })).toMatchObject({
        downRedPercent: 5,
        warning: 'config.json has unknown keys (overview.redPercent): they are ignored.',
      });
      expect(await load({ looks: 'bars' })).toEqual({
        ...DEFAULT_CONFIG.overview,
        warning: 'config.json has unknown keys (overview.looks): they are ignored.',
      });
    });
  });

  describe('maps', () => {
    const load = async (maps: unknown, mode: 'demo' | 'live' = 'demo') => {
      respond(JSON.stringify({ maps }));
      const { config, warning } = await loadConfig('/', mode);
      return { ...config.maps, warning };
    };
    const DEFAULTS = { layout: 'auto', hostsMax: 60, marksMax: 1000 };
    const LAYOUT = 'maps.layout must be auto, hosts, marks, racks, bars or dots';
    const HOSTS_MAX = 'maps.hostsMax must be a whole number from 0 to 200';
    const MARKS_MAX = 'maps.marksMax must be a whole number from 100 to 20000';
    const invalid = (problem: string) =>
      `config.json has invalid values (${problem}): the defaults are used for them.`;

    it('starts as BBUI takes it, at 60 and 1000 hosts, on both modes', async () => {
      expect(DEFAULT_CONFIG.maps).toEqual(DEFAULTS);
      for (const mode of ['demo', 'live'] as const) {
        expect(await load(undefined, mode)).toEqual({ ...DEFAULTS, warning: null });
        expect(await load({}, mode)).toEqual({ ...DEFAULTS, warning: null });
      }
    });

    it.each(['auto', 'hosts', 'marks', 'racks', 'bars', 'dots'])(
      'takes the layout %s',
      async (layout) => {
        expect(await load({ layout })).toEqual({ ...DEFAULTS, layout, warning: null });
      }
    );

    it.each(['rings', 'Racks', 3, null])('refuses %j for the layout', async (layout) => {
      expect(await load({ layout, hostsMax: 20 })).toEqual({
        ...DEFAULTS,
        hostsMax: 20,
        warning: invalid(LAYOUT),
      });
    });

    it.each([
      ['hostsMax', 0, 0],
      ['hostsMax', 200, 200],
      ['hostsMax', '60', 60],
      ['marksMax', 100, 100],
      ['marksMax', 20000, 20000],
    ])('takes for %s %j', async (key, value, expected) => {
      expect(await load({ [key]: value })).toEqual({
        ...DEFAULTS,
        [key]: expected,
        warning: null,
      });
    });

    it.each([
      ['hostsMax', 201, HOSTS_MAX],
      ['hostsMax', -1, HOSTS_MAX],
      ['hostsMax', 2.5, HOSTS_MAX],
      ['marksMax', 99, MARKS_MAX],
      ['marksMax', 20001, MARKS_MAX],
    ])('refuses for %s %j', async (key, value, problem) => {
      expect(await load({ [key]: value })).toEqual({ ...DEFAULTS, warning: invalid(problem) });
    });

    it('refuses what is not an object, and names an unknown key', async () => {
      expect(await load([])).toEqual({
        ...DEFAULTS,
        warning: invalid('maps must be an object'),
      });
      expect(await load({ max: 5 })).toEqual({
        ...DEFAULTS,
        warning: 'config.json has unknown keys (maps.max): they are ignored.',
      });
    });
  });

  describe('operations', () => {
    it('defaults to 5, 75, 30, 120 and 120', () => {
      expect(DEFAULT_OPERATIONS).toEqual({
        stormWindowMin: 5,
        stormRackPercent: 75,
        ageAmberMin: 30,
        ageRedMin: 120,
        noUpdateMin: 120,
      });
      expect(DEFAULT_CONFIG.operations).toEqual(DEFAULT_OPERATIONS);
    });

    it('reads the five keys', async () => {
      const operations = {
        stormWindowMin: 10,
        stormRackPercent: 90,
        ageAmberMin: 15,
        ageRedMin: 60,
        noUpdateMin: 240,
      };
      respond(JSON.stringify({ operations }));
      expect(await loadConfig()).toEqual({
        config: { ...DEFAULT_CONFIG, operations },
        warning: null,
      });
    });

    it('falls back per key out of range, with the banner', async () => {
      respond(
        JSON.stringify({
          operations: {
            stormWindowMin: 61,
            stormRackPercent: 49,
            ageAmberMin: 0,
            ageRedMin: 2881,
            noUpdateMin: 9.5,
          },
        })
      );
      const { config, warning } = await loadConfig();
      expect(config.operations).toEqual(DEFAULT_OPERATIONS);
      expect(warning).toMatch(/operations\.stormWindowMin/);
      expect(warning).toMatch(/operations\.noUpdateMin/);
    });

    it('keeps the valid keys next to an invalid one', async () => {
      respond(JSON.stringify({ operations: { stormWindowMin: 0, noUpdateMin: 30 } }));
      const { config, warning } = await loadConfig();
      expect(config.operations).toEqual({ ...DEFAULT_OPERATIONS, noUpdateMin: 30 });
      expect(warning).toMatch(/operations\.stormWindowMin/);
    });

    it.each([
      [60, 60],
      [90, 60],
    ])('amber at %i and red at %i take both defaults, with the banner', async (amber, red) => {
      respond(JSON.stringify({ operations: { ageAmberMin: amber, ageRedMin: red } }));
      const { config, warning } = await loadConfig();
      expect(config.operations.ageAmberMin).toBe(DEFAULT_OPERATIONS.ageAmberMin);
      expect(config.operations.ageRedMin).toBe(DEFAULT_OPERATIONS.ageRedMin);
      expect(warning).toMatch(/ageAmberMin must be below/);
    });

    it('takes digit strings, as the template writes them', async () => {
      respond(JSON.stringify({ operations: { stormWindowMin: '7', ageRedMin: '240' } }));
      const { config, warning } = await loadConfig();
      expect(config.operations).toEqual({
        ...DEFAULT_OPERATIONS,
        stormWindowMin: 7,
        ageRedMin: 240,
      });
      expect(warning).toBeNull();
    });

    it('refuses a non-digit string, and an operations that is not an object', async () => {
      respond(JSON.stringify({ operations: { stormWindowMin: '7 min' } }));
      expect((await loadConfig()).warning).toMatch(/operations\.stormWindowMin/);
      respond(JSON.stringify({ operations: 'fast' }));
      const { config, warning } = await loadConfig();
      expect(config.operations).toEqual(DEFAULT_OPERATIONS);
      expect(warning).toMatch(/operations must be an object/);
    });
  });

  describe('hosts', () => {
    it('defaults to risk, with no warning when the section is absent', async () => {
      expect(DEFAULT_CONFIG.hosts.verdictColor).toBe('risk');
      respond(JSON.stringify({ clusterName: 'hpc' }));
      expect((await loadConfig()).warning).toBeNull();
    });

    it.each(['amber', 'worst'])('reads the verdict colour %s', async (value) => {
      respond(JSON.stringify({ hosts: { verdictColor: value } }));
      const { config, warning } = await loadConfig();
      expect(config.hosts).toEqual({ ...DEFAULT_CONFIG.hosts, verdictColor: value });
      expect(warning).toBeNull();
    });

    it('a colour that is not one of the three keeps risk, warns, and keeps the rest of the file', async () => {
      respond(JSON.stringify({ clusterName: 'hpc', hosts: { verdictColor: 'red' } }));
      const { config, warning } = await loadConfig();
      expect(config.hosts).toEqual(DEFAULT_CONFIG.hosts);
      expect(config.clusterName).toBe('hpc');
      expect(warning).toMatch(/hosts\.verdictColor must be risk, amber or worst/);
    });

    it('warns on an unknown key under hosts', async () => {
      respond(JSON.stringify({ hosts: { verdictColor: 'worst', colour: 'x' } }));
      const { config, warning } = await loadConfig();
      expect(config.hosts.verdictColor).toBe('worst');
      expect(warning).toBe('config.json has unknown keys (hosts.colour): they are ignored.');
    });

    it('finds the host in host, then node, and its BMC at <host>-bmc by default, on a live site too', () => {
      const names = { labels: ['host', 'node'], bmcName: '{host}-bmc' };
      expect(DEFAULT_CONFIG.hosts).toMatchObject({ verdictColor: 'risk', ...names });
      expect(LIVE_DEFAULTS.hosts).toEqual(DEFAULT_CONFIG.hosts);
    });

    it('reads the labels and the name of a BMC', () => {
      const hosts = { labels: ['nodename'], bmcName: 'bmc-{host}' };
      const { config, warning } = validateConfig({ hosts });
      expect(config.hosts).toEqual({ ...DEFAULT_CONFIG.hosts, ...hosts });
      expect(warning).toBeNull();
      // With no label, `instance` alone names the host.
      const none = validateConfig({ hosts: { labels: [] } });
      expect(none.config.hosts.labels).toEqual([]);
      expect(none.warning).toBeNull();
    });

    it.each([
      ['a string', 'host'],
      ['null', null],
      ['a list with a number', ['host', 1]],
      ['a list with an empty name', ['host', '']],
      ['a list with a name no label has', ['host name']],
    ])('labels that are %s give the default and a warning naming the key', (_name, labels) => {
      const { config, warning } = validateConfig({ hosts: { labels, bmcName: '{host}-ipmi' } });
      expect(config.hosts.labels).toEqual(['host', 'node']);
      expect(config.hosts.bmcName).toBe('{host}-ipmi');
      expect(warning).toBe(
        'config.json has invalid values (hosts.labels must be a list of label names, such as ["host", "node"]): the defaults are used for them.'
      );
    });

    it.each(['', 'bmc', '{host}-{host}', '{Host}-bmc', '{host}-bmc:9290', 'bmc:{host}', 5, null])(
      'a bmcName that is %j gives the default and a warning naming the key',
      (bmcName) => {
        const { config, warning } = validateConfig({ hosts: { bmcName } });
        expect(config.hosts).toEqual(DEFAULT_CONFIG.hosts);
        expect(warning).toBe(
          'config.json has invalid values (hosts.bmcName must hold {host} once and no colon, such as {host}-bmc): the defaults are used for them.'
        );
      }
    );

    const PREFIXES = { rackPrefix: ['rack'], islandPrefix: ['island', 'iceberg'] };

    it('finds the racks in rack, and the islands in island, then iceberg, by default', () => {
      expect(DEFAULT_CONFIG.hosts).toMatchObject(PREFIXES);
    });

    it('reads a prefix as a text or as a list, and none in an empty list', () => {
      const read = (hosts: unknown) => {
        const { config, warning } = validateConfig({ hosts });
        expect(warning).toBeNull();
        return [config.hosts.rackPrefix, config.hosts.islandPrefix];
      };
      expect(read({ rackPrefix: 'rack_' })).toEqual([['rack_'], ['island', 'iceberg']]);
      expect(read({ rackPrefix: ['bay', 'r'], islandPrefix: 'cell-' })).toEqual([
        ['bay', 'r'],
        ['cell-'],
      ]);
      expect(read({ rackPrefix: [], islandPrefix: [] })).toEqual([[], []]);
      const longest = 'a'.repeat(40);
      expect(read({ rackPrefix: Array(8).fill(longest) })[0]).toHaveLength(8);
    });

    it.each([
      ['an empty text', ''],
      ['null', null],
      ['a number', 5],
      ['41 characters', 'a'.repeat(41)],
      ['a text with a space', 'my rack'],
      ['a regex', 'rack.*'],
      ['a list with an empty text', ['rack', '']],
      ['a list with a number', ['rack', 1]],
      ['a list of 9', 'abcdefghi'.split('')],
    ])('a prefix that is %s gives the default and a warning naming the key', (_name, value) => {
      for (const key of ['rackPrefix', 'islandPrefix']) {
        const { config, warning } = validateConfig({
          hosts: { [key]: value, bmcName: '{host}-i' },
        });
        expect(config.hosts).toMatchObject({ ...PREFIXES, bmcName: '{host}-i' });
        expect(warning).toBe(
          `config.json has invalid values (hosts.${key} must be the start of a group's name, 1 to 40 letters, digits, _ or -, or a list of 8 at most): the defaults are used for them.`
        );
      }
    });

    it.each([
      ['the same in both', { rackPrefix: 'cell', islandPrefix: ['bay', 'cell'] }],
      ['rack in one and rack_ in the other', { rackPrefix: 'rack', islandPrefix: 'rack_' }],
      ['one that is the default of the other', { rackPrefix: 'iceberg-' }],
    ])('refuses both prefixes when they share one: %s', (_name, hosts) => {
      const { config, warning } = validateConfig({ hosts });
      expect(config.hosts).toMatchObject(PREFIXES);
      expect(warning).toBe(
        'config.json has invalid values (hosts.rackPrefix and hosts.islandPrefix must not have a prefix in common): the defaults are used for them.'
      );
    });

    it('takes island for the racks of a site that says it has no island', () => {
      const { config, warning } = validateConfig({
        hosts: { rackPrefix: 'island', islandPrefix: [] },
      });
      expect(config.hosts).toMatchObject({ rackPrefix: ['island'], islandPrefix: [] });
      expect(warning).toBeNull();
    });
  });

  describe('logs', () => {
    const LOGS = {
      selector: [{ name: 'job', op: '=', value: 'syslog' }],
      labels: { host: 'host', unit: 'app', level: 'level', group: null },
      datasource: null,
    };

    it('are the labels of a BlueBanquise site by default, and only the demo has a data source', () => {
      expect(LIVE_DEFAULTS.logs).toEqual(LOGS);
      expect(DEFAULT_CONFIG.logs).toEqual({ ...LOGS, datasource: 'loki' });
      expect(validateConfig({}, LIVE_DEFAULTS)).toEqual({ config: LIVE_DEFAULTS, warning: null });
    });

    it.each([
      ['in braces', '{job="syslog", site="a\\"b"}'],
      ['without them', 'job="syslog", site="a\\"b"'],
      ['with spaces around', ' { job="syslog", site="a\\"b" } '],
    ])('reads a selector %s', (_, selector) => {
      const { config, warning } = validateConfig({ logs: { selector } }, LIVE_DEFAULTS);
      expect(config.logs).toEqual({
        ...LOGS,
        selector: [
          { name: 'job', op: '=', value: 'syslog' },
          { name: 'site', op: '=', value: 'a"b' },
        ],
      });
      expect(warning).toBeNull();
    });

    it('takes a selector with one matcher that needs a value, whatever the others', () => {
      const selector = '{job=~"sys.+", env!="test", site=~".*"}';
      const { config, warning } = validateConfig({ logs: { selector } }, LIVE_DEFAULTS);
      expect(config.logs.selector).toHaveLength(3);
      expect(warning).toBeNull();
    });

    it.each(['(?i)syslog', '[[:alpha:]]+', String.raw`\\pL+`])(
      'leaves to Loki the expression %s, which the browser cannot read',
      (value) => {
        const selector = `{job=~"${value}", env!~"(?i)test"}`;
        const { config, warning } = validateConfig({ logs: { selector } }, LIVE_DEFAULTS);
        expect(`{${formatMatchers(config.logs.selector)}}`).toBe(selector);
        expect(warning).toBeNull();
      }
    );

    it.each([
      ['empty braces', '{}'],
      ['an empty text', ''],
      ['a regex that matches an empty value', '{job=~".*"}'],
      ['an empty value', '{job=""}'],
      ['matchers that only leave out', '{job!="syslog"}'],
      ['one that only leaves out, which the browser cannot read', '{job!~"(?i)syslog"}'],
      ['a brace that does not close', '{job="syslog"'],
      ['a brace that does not open', 'job="syslog"}'],
      ['a line filter', '{job="syslog"} |= "x"'],
      ['a list', ['job="syslog"']],
      ['null', null],
    ])('refuses %s as a selector, and keeps the default', (_, selector) => {
      const { config, warning } = validateConfig({ logs: { selector } }, LIVE_DEFAULTS);
      expect(config.logs).toEqual(LOGS);
      expect(warning).toBe(
        'config.json has invalid values (logs.selector must be a Loki selector that needs a value, such as {job="syslog"}): the defaults are used for them.'
      );
    });

    it('reads the labels and the data source, and takes an empty group or data source for none', () => {
      const labels = { host: 'hostname', unit: 'service_name', level: 'severity', group: 'fn' };
      const { config, warning } = validateConfig(
        { logs: { labels, datasource: ' P8E80F9AEF21F6940 ' } },
        LIVE_DEFAULTS
      );
      expect(config.logs).toEqual({ ...LOGS, labels, datasource: 'P8E80F9AEF21F6940' });
      expect(warning).toBeNull();
      for (const none of ['', null]) {
        expect(
          validateConfig({ logs: { labels: { group: none }, datasource: none } }, config)
        ).toEqual({
          config: {
            ...config,
            logs: { ...config.logs, labels: { ...labels, group: null }, datasource: null },
          },
          warning: null,
        });
      }
    });

    it.each(['host', 'unit', 'level', 'group'])('refuses a %s that is no label name', (key) => {
      for (const label of ['service.name', '1st', 'a b', 3]) {
        const { config, warning } = validateConfig(
          { logs: { labels: { [key]: label } } },
          LIVE_DEFAULTS
        );
        expect(config.logs).toEqual(LOGS);
        expect(warning).toBe(
          `config.json has invalid values (logs.labels.${key} must be a label name, such as host): the defaults are used for them.`
        );
      }
    });

    it('refuses an empty host, unit or level, a data source that is no text, and what is no object', () => {
      const problems = (logs: unknown) => {
        const { config, warning } = validateConfig({ logs }, LIVE_DEFAULTS);
        expect(config.logs).toEqual(LOGS);
        return warning;
      };
      for (const key of ['host', 'unit', 'level']) {
        for (const none of ['', null]) {
          expect(problems({ labels: { [key]: none } })).toContain(`logs.labels.${key} must be`);
        }
      }
      expect(problems({ datasource: 4 })).toContain('logs.datasource must be the uid');
      expect(problems('syslog')).toContain('logs must be an object');
      expect(problems({ labels: ['host'] })).toContain('logs.labels must be an object');
    });

    it('reports the keys that nothing reads', () => {
      const { config, warning } = validateConfig(
        { logs: { label: {}, labels: { hosts: 'h', host: 'h' } } },
        LIVE_DEFAULTS
      );
      expect(config.logs.labels.host).toBe('h');
      expect(warning).toBe(
        'config.json has unknown keys (logs.label, logs.labels.hosts): they are ignored.'
      );
    });
  });

  describe('unknown keys', () => {
    it('warns on an unknown key under links, slurm or kpis, and keeps the known values', async () => {
      respond(
        JSON.stringify({
          links: { grafna: 'http://x', grafana: 'http://g:3000' },
          slurm: { partitionsLayout: 'table', layout: 'x' },
          kpis: { cpu: 'sum(x)', cpuAllocated: 'sum(y)' },
        })
      );
      const { config, warning } = await loadConfig();
      expect(warning).toBe(
        'config.json has unknown keys (links.grafna, slurm.layout, kpis.cpu): they are ignored.'
      );
      expect(config.links.grafana).toBe('http://g:3000');
      expect(config.slurm.partitionsLayout).toBe('table');
      expect(config.kpis.cpuAllocated).toBe('sum(y)');
      expect(config.links).not.toHaveProperty('grafna');
    });

    it('says both kinds in one banner', async () => {
      respond(JSON.stringify({ links: { grafana: 'nope', grafna: 'http://x' } }));
      const { warning } = await loadConfig();
      expect(warning).toBe(
        'config.json has invalid values (links.grafana must be an http(s) URL): the defaults are used for them. It also has unknown keys (links.grafna): they are ignored.'
      );
    });

    it('warns on a key named like an Object.prototype member', async () => {
      respond('{"links":{"constructor":"x"},"slurm":{"toString":1},"kpis":{"__proto__":"y"}}');
      const { warning } = await loadConfig();
      expect(warning).toBe(
        'config.json has unknown keys (links.constructor, slurm.toString, kpis.__proto__): they are ignored.'
      );
    });

    it('warns on an unknown key under operations, and keeps the known values', async () => {
      respond(JSON.stringify({ operations: { ageAmber: 10, ageAmberMin: 15 } }));
      const { config, warning } = await loadConfig();
      expect(warning).toBe('config.json has unknown keys (operations.ageAmber): they are ignored.');
      expect(config.operations.ageAmberMin).toBe(15);
      expect(config.operations).not.toHaveProperty('ageAmber');
    });

    it('an unknown top-level key stays silent', async () => {
      respond(JSON.stringify({ clusterName: 'hpc', theme: 'dark' }));
      const { config, warning } = await loadConfig();
      expect(config.clusterName).toBe('hpc');
      expect(warning).toBeNull();
    });
  });

  describe('nodeMapStyle', () => {
    it('defaults to the BlueBanquise preset', () => {
      expect(DEFAULT_CONFIG.nodeMapStyle).toEqual(DEFAULT_NODE_MAP_STYLE);
    });

    it('reads nodeMapStyle', async () => {
      respond(JSON.stringify({ nodeMapStyle: { preset: 'colorblind' } }));
      const { config, warning } = await loadConfig();
      expect(config.nodeMapStyle.preset).toBe('colorblind');
      expect(warning).toBeNull();
    });

    it('reports a bad nodeMapStyle and keeps the rest', async () => {
      respond(JSON.stringify({ clusterName: 'hpc', nodeMapStyle: { preset: 'neon' } }));
      const { config, warning } = await loadConfig();
      expect(config.clusterName).toBe('hpc');
      expect(config.nodeMapStyle.preset).toBe('bluebanquise');
      expect(warning).toMatch(/invalid values \(nodeMapStyle: .*neon/);
    });

    it('reports an unknown key under nodeMapStyle with the unknown keys', async () => {
      respond(JSON.stringify({ nodeMapStyle: { preset: 'shapes', presets: 'x' } }));
      const { warning } = await loadConfig();
      expect(warning).toBe(
        'config.json has unknown keys (nodeMapStyle.presets): they are ignored.'
      );
    });

    it('names an identical pair of a deployed nodeMapStyle', async () => {
      const edit = { intent: 'success', fill: 'solid', shape: 'square' };
      respond(
        JSON.stringify({
          nodeMapStyle: { preset: 'bluebanquise', states: { slurm: { mix: edit } } },
        })
      );
      const { config, warning } = await loadConfig();
      expect(warning).toContain('nodeMapStyle draws Mixed and Allocated the same.');
      expect(config.nodeMapStyle.states.slurm?.mix).toEqual(edit);
    });
  });

  describe('customLinks', () => {
    const good = { name: 'Wiki', url: 'https://wiki.example/' };
    const load = async (customLinks: unknown) => {
      respond(JSON.stringify({ customLinks }));
      return loadConfig();
    };
    const dropped = (problem: string) =>
      `config.json leaves custom links out (${problem}): they are not shown.`;

    it('a missing key gives [] and no warning', async () => {
      respond('{}');
      const { config, warning } = await loadConfig();
      expect(config.customLinks).toEqual([]);
      expect(warning).toBeNull();
    });

    it('an empty list gives []', async () => {
      const { config, warning } = await load([]);
      expect(config.customLinks).toEqual([]);
      expect(warning).toBeNull();
    });

    it('an old config.json without customLinks loads with no warning', async () => {
      respond(
        JSON.stringify({
          clusterName: 'atlas',
          links: {
            grafana: 'http://mg1:3000/d/bb-node/node',
            explore: 'http://mg1:3000/explore',
            alertmanager: 'http://mg1:9093',
            prometheus: 'http://mg1:9090',
            thanos: 'http://mg1:10902',
          },
          slurm: { partitionsLayout: 'auto', partitionsCardsMax: '4' },
          hosts: { verdictColor: 'risk' },
          nodeMapStyle: { preset: 'bluebanquise' },
        })
      );
      const { config, warning } = await loadConfig();
      expect(warning).toBeNull();
      expect(config.customLinks).toEqual([]);
    });

    it('a value that is not a list gives [] and a warning', async () => {
      const { config, warning } = await load('x');
      expect(config.customLinks).toEqual([]);
      expect(warning).toBe(
        'config.json has invalid values (customLinks must be a list): the defaults are used for them.'
      );
    });

    it.each(['javascript:alert(1)', 'ftp://x', 'not a url'])(
      'drops a link whose url is %s',
      async (url) => {
        const { config, warning } = await load([{ name: 'Bad', url }]);
        expect(config.customLinks).toEqual([]);
        expect(warning).toBe(dropped('customLinks[0].url must be an http(s) URL'));
      }
    );

    it.each(['', '   ', 'x'.repeat(41)])('drops a link whose name is %j', async (name) => {
      const { config, warning } = await load([{ name, url: good.url }]);
      expect(config.customLinks).toEqual([]);
      expect(warning).toBe(dropped('customLinks[0].name must be 1 to 40 characters'));
    });

    it('names every link it drops, one reason each, and keeps the others', async () => {
      const { config, warning } = await load([
        { name: '', url: good.url },
        good,
        { name: 'Bad', url: 'ftp://x' },
        null,
      ]);
      expect(config.customLinks).toEqual([good]);
      expect(warning).toBe(
        dropped(
          [
            'customLinks[0].name must be 1 to 40 characters',
            'customLinks[2].url must be an http(s) URL',
            'customLinks[3] must be an object',
          ].join('; ')
        )
      );
    });

    it('drops an item that is not an object and keeps the others', async () => {
      const { config, warning } = await load([null, good]);
      expect(config.customLinks).toEqual([good]);
      expect(warning).toBe(dropped('customLinks[0] must be an object'));
    });

    it('drops a link whose operatorsOnly is not a boolean', async () => {
      const { config, warning } = await load([{ ...good, operatorsOnly: 'yes' }]);
      expect(config.customLinks).toEqual([]);
      expect(warning).toBe(dropped('customLinks[0].operatorsOnly must be true or false'));
    });

    it('drops a link with an unknown key, so a typo never shows an operators link to viewers', async () => {
      const { config, warning } = await load([{ ...good, operatorOnly: true }, good]);
      expect(config.customLinks).toEqual([good]);
      expect(warning).toBe(dropped('customLinks[0] has an unknown key: operatorOnly'));
    });

    it('names every unknown key of a link, comma-separated', async () => {
      const { config, warning } = await load([{ ...good, operatorOnly: true, color: 'red' }]);
      expect(config.customLinks).toEqual([]);
      expect(warning).toBe(dropped('customLinks[0] has an unknown key: operatorOnly, color'));
    });

    it.each([[[]], [5], ['x'], [{ name: 1 }], [{ name: 'a' }]])(
      'never throws on the hostile item %j and drops it with a warning',
      async (item) => {
        const { config, warning } = await load([item, good]);
        expect(config.customLinks).toEqual([good]);
        expect(warning).not.toBeNull();
      }
    );

    it('drops an item parsed from JSON with a __proto__ key', async () => {
      respond(`{"customLinks":[{"name":"a","url":"https://a.example","__proto__":{"x":1}}]}`);
      const { config, warning } = await loadConfig();
      expect(config.customLinks).toEqual([]);
      expect(warning).toBe(dropped('customLinks[0] has an unknown key: __proto__'));
    });

    it('stores the name trimmed and keeps operatorsOnly and the icon as written', async () => {
      const { config, warning } = await load([
        { name: '  Wiki  ', url: good.url, icon: 'no-such-icon', operatorsOnly: true },
        { ...good, icon: '' },
      ]);
      expect(config.customLinks).toEqual([
        { name: 'Wiki', url: good.url, icon: 'no-such-icon', operatorsOnly: true },
        good,
      ]);
      expect(warning).toBeNull();
    });

    it('keeps the first 20 links of 21 and warns once', async () => {
      const links = Array.from({ length: 21 }, (_, i) => ({ name: `L${i}`, url: good.url }));
      const { config, warning } = await load(links);
      expect(config.customLinks).toEqual(links.slice(0, 20));
      expect(warning).toBe(dropped('customLinks has more than 20 links: the rest are dropped'));
    });
  });
});

// What the image's template gives when none of its variables is set.
const EMPTY = {
  clusterName: '',
  links: { grafana: '', explore: '', alertmanager: '', prometheus: '', thanos: '' },
  slurm: { partitionsLayout: '', partitionsCardsMax: '' },
  hosts: { verdictColor: '' },
  nodeMapStyle: { preset: '' },
};

describe('an empty string', () => {
  it('is a value that is not set in the demo too: its defaults, no warning', () => {
    expect(validateConfig(EMPTY)).toEqual({ config: DEFAULT_CONFIG, warning: null });
  });

  it('as the preset keeps the edits to single states', () => {
    const edit = { intent: 'violet', fill: 'hatched', shape: 'square' };
    const states = { slurm: { mix: edit } };
    const { config, warning } = validateConfig({ nodeMapStyle: { preset: '', states } });
    expect(config.nodeMapStyle).toEqual({ preset: 'bluebanquise', states });
    expect(warning).toBeNull();
  });

  it('is still refused as an expression, which the template does not write', () => {
    const { config, warning } = validateConfig({ kpis: { cpuAllocated: '' } });
    expect(config.kpis).toEqual(DEFAULT_CONFIG.kpis);
    expect(warning).toMatch(/kpis\.cpuAllocated/);
  });

  it('is not a blank one: spaces are an invalid name', () => {
    expect(validateConfig({ clusterName: '  ' }).warning).toMatch(/clusterName/);
  });
});

describe('a live site', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has no link and a plain name when nothing is set', () => {
    expect(validateConfig(EMPTY, LIVE_DEFAULTS)).toEqual({ config: LIVE_DEFAULTS, warning: null });
    expect(LIVE_DEFAULTS.clusterName).toBe('Cluster');
    expect(Object.values(LIVE_DEFAULTS.links)).toEqual([null, null, null, null, null]);
  });

  it('a broken config.json on a live site keeps it live, with a warning', async () => {
    respond('{"clusterName": ');
    const { config, warning } = await loadConfig('/webui/bbui/', 'live');
    expect(config).toEqual(LIVE_DEFAULTS);
    expect(warning).toBe('config.json is not valid JSON: using the defaults.');
  });

  it('keeps what is set, and leaves out a link that is not valid, with its warning', async () => {
    respond(
      JSON.stringify({
        ...EMPTY,
        clusterName: 'hpc',
        links: { grafana: 'https://g.example/d/x', prometheus: 'javascript:alert(1)' },
      })
    );
    const { config, warning } = await loadConfig('/', 'live');
    expect(config).toEqual({
      ...LIVE_DEFAULTS,
      clusterName: 'hpc',
      links: { ...LIVE_DEFAULTS.links, grafana: 'https://g.example/d/x' },
    });
    expect(warning).toMatch(/links\.prometheus must be an http\(s\) URL/);
  });

  it.each([
    ['a 404', '', { status: 404, type: 'text/plain' }, null],
    ['a page that is not JSON', '<!doctype html>', { type: 'text/html' }, null],
    ['an HTTP error', '', { status: 502 }, 'config.json answered HTTP 502: using the defaults.'],
    ['a list', '[]', {}, 'config.json is not a JSON object: using the defaults.'],
  ])('%s gives none of the demo', async (_, body, init, warning) => {
    respond(body, init);
    expect(await loadConfig('/', 'live')).toEqual({ config: LIVE_DEFAULTS, warning });
  });

  it('no answer at all gives none of the demo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await loadConfig('/', 'live')).toEqual({
      config: LIVE_DEFAULTS,
      warning: 'config.json could not be fetched: using the defaults.',
    });
  });
});
