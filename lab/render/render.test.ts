import { readFileSync, readdirSync } from 'node:fs';
import { createServer, Agent, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GROUPS, INVENTORY } from '../../src/sim/inventory';
import { SCENARIOS } from '../../src/sim/scenarios';
import { createWorld } from '../../src/sim/world';
import { createExporterHandler, type ExporterKind } from '../site/http/exporters';
import { createProposed } from '../site/proposed';
import { render, type RenderInput } from './render';
import { readReference, RenderError } from './reference';

const LAB = join(__dirname, '..');
const REFERENCE = join(LAB, 'reference', 'inventory', 'group_vars', 'all');
const PROD = join(LAB, 'config', 'rules', 'prod');
const HEADER =
  "# Rendered by make lab-render from lab/reference/ and the simulator's inventory: do not edit.";

const prodRules = new Map(
  readdirSync(PROD)
    .filter((f) => f.endsWith('.yml'))
    .map((f) => [f, readFileSync(join(PROD, f), 'utf8')])
);
const demoRules = readFileSync(join(LAB, 'config', 'demo.yml'), 'utf8');
const input: RenderInput = {
  reference: readReference(REFERENCE),
  inventory: { groups: GROUPS, hosts: INVENTORY },
  prodRules,
  demoRules,
};
const out = render(input);
const doc = (path: string) => parse(out.get(path) as string);

describe('render: the names', () => {
  it("aliases the site by the inventory's names and lists the prod rules", () => {
    const compose = doc('compose.yml');
    const aliases: string[] = compose.services.site.networks.default.aliases;
    expect(aliases).toEqual(INVENTORY.map((h) => h.name));
    expect(aliases).toHaveLength(488);
    expect(new Set(aliases).size).toBe(488);
    expect(aliases).toContain('mg1');
    expect(compose.services.site.environment.LAB_PROD_RULES).toBe(
      'up.yml,cpu.yml,memory.yml,hwmon.yml,ipmi_exporter.yml,slurm.yml,prometheus-alert.yml'
    );
  });
});

describe('render: the rules', () => {
  it('writes the prod rules as they are, with no header', () => {
    expect(prodRules.size).toBe(7);
    for (const [name, text] of prodRules) {
      expect(out.get(`prometheus/rules/prod/${name}`)).toBe(text);
    }
    expect(out.get('prometheus/rules/demo.yml')).toBe(demoRules);
  });

  it('writes the bluebanquise group from the reference', () => {
    const [group] = doc('prometheus/rules/bluebanquise.yml').groups;
    expect(group.name).toBe('bluebanquise');
    expect(group.rules).toContainEqual(
      expect.objectContaining({
        alert: 'BlueBanquiseHostError',
        expr: 'bluebanquise_supervision_host_state{state="error"} == 1',
        for: '1m',
        labels: { severity: 'critical' },
      })
    );
    expect(group.rules).toContainEqual(
      expect.objectContaining({ record: 'instance:node_memory_used:percent' })
    );
  });

  it('has the four demo alerts', () => {
    const rules = doc('prometheus/rules/demo.yml').groups[0].rules;
    expect(rules.map((r: { alert: string }) => r.alert)).toEqual([
      'DemoGPUThermalThrottling',
      'DemoGPUXidError',
      'DemoHostDown',
      'DemoBMCDown',
    ]);
    for (const r of rules) expect(r.labels.demo).toBe('true');
  });
});

describe('render: refusals', () => {
  it('names a listed rule with no file', () => {
    const rules = new Map(prodRules);
    rules.delete('slurm.yml');
    expect(() => render({ ...input, prodRules: rules })).toThrow(RenderError);
    expect(() => render({ ...input, prodRules: rules })).toThrow(/slurm/);
  });

  it('names a file that no name lists', () => {
    const rules = new Map(prodRules).set('ntp.yml', 'groups: []\n');
    expect(() => render({ ...input, prodRules: rules })).toThrow(RenderError);
    expect(() => render({ ...input, prodRules: rules })).toThrow(/ntp\.yml/);
  });
});

describe('render: the files', () => {
  it('writes the Alloy config among 53 files', () => {
    expect(out.has('alloy/config.alloy')).toBe(true);
    expect(out.size).toBe(53);
  });

  it('starts each generated file with the header, and every YAML file parses', () => {
    const verbatim = (p: string) =>
      /^prometheus(-tests)?\/rules\/prod\//.test(p) || p.endsWith('demo.yml');
    expect(out.has('prometheus/prometheus.yml')).toBe(true);
    expect(out.has('alertmanager/alertmanager.yml')).toBe(true);
    expect(out.has('prometheus/targets/fn_gpu_dcgm_exporter/bb_targets.yml')).toBe(true);
    for (const [path, text] of out) {
      if (path.endsWith('.alloy')) {
        expect(text.startsWith(`// ${HEADER.slice(2)}\n`), path).toBe(true);
        continue;
      }
      expect(() => parse(text), path).not.toThrow();
      if (!verbatim(path)) expect(text.startsWith(`${HEADER}\n`), path).toBe(true);
    }
  });
});

describe('render: the variant of the lab tests', () => {
  const NODE = 'targets/fn_compute_node_exporter/bb_targets.yml';
  const BMC = 'targets/ipmi_hw_supermicro_as2125/bb_targets.yml';
  const pathsOf = (dir: string) =>
    [...out.keys()].filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1));
  const targetsOf = (dir: string): { targets: string[]; labels: Record<string, string> }[] =>
    pathsOf(dir)
      .filter((p) => p.startsWith('targets/'))
      .flatMap((p) => doc(`${dir}/${p}`));

  it('has the files of prometheus/, the same but for two', () => {
    const paths = pathsOf('prometheus');
    expect(pathsOf('prometheus-tests')).toEqual(paths);
    const other = paths.filter(
      (p) => out.get(`prometheus-tests/${p}`) !== out.get(`prometheus/${p}`)
    );
    expect(other).toEqual([NODE, BMC]);
  });

  it('has the same 1044 targets, c020 and the BMC of c200 without their host label', () => {
    const [plain, tests] = [targetsOf('prometheus'), targetsOf('prometheus-tests')];
    expect(tests).toHaveLength(1044);
    const changed = plain.flatMap((group, i) =>
      JSON.stringify(group) === JSON.stringify(tests[i]) ? [] : [[group, tests[i]]]
    );
    const labels = { fn: 'fn_compute', cluster: 'atlas' };
    expect(changed).toEqual([
      [
        { targets: ['c020:9100'], labels: { host: 'c020', rack: 'r01', ...labels } },
        { targets: ['c020:9100'], labels: { rack: 'r01', ...labels } },
      ],
      [
        { targets: ['c200-bmc'], labels: { host: 'c200', rack: 'r07', ...labels } },
        { targets: ['c200-bmc'], labels: { rack: 'r07', ...labels } },
      ],
    ]);
  });
});

describe('render: the render and the site agree', () => {
  const servers: Server[] = [];
  const agent = new Agent({ keepAlive: true, maxSockets: 32 });
  const ports = {} as Record<ExporterKind, number>;
  const world = createWorld(Date.UTC(2026, 11, 11, 9, 0, 0));

  beforeAll(async () => {
    for (const kind of ['node', 'dcgm', 'ipmi', 'slurm', 'supervision'] as const) {
      const server = createServer(
        createExporterHandler(kind, {
          world: () => world,
          proposed: createProposed(true),
          log: () => {},
        })
      );
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      ports[kind] = (server.address() as AddressInfo).port;
    }
  });
  afterAll(async () => {
    agent.destroy();
    await Promise.all(
      servers.map(
        (s) =>
          new Promise<void>((resolve) => {
            s.closeAllConnections();
            s.close(() => resolve());
          })
      )
    );
  });

  const status = (port: number, path: string, host: string) =>
    new Promise<number>((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, path, headers: { Host: host }, agent },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode ?? 0));
        }
      );
      req.on('error', reject);
      req.end();
    });

  it('answers 200 to every target', async () => {
    const config = doc('prometheus/prometheus.yml');
    const jobs: Record<string, { params?: { module: string[] } }> = Object.fromEntries(
      config.scrape_configs.map((j: { job_name: string }) => [j.job_name, j])
    );
    const requests: { job: string; port: number; path: string; host: string }[] = [];
    for (const [path, text] of out) {
      const m = /^prometheus\/targets\/([^/]+)\/bb_targets\.yml$/.exec(path);
      if (!m) continue;
      const job = m[1];
      const kind: ExporterKind | null = job.endsWith('_node_exporter')
        ? 'node'
        : job.endsWith('_dcgm_exporter')
          ? 'dcgm'
          : job.startsWith('ipmi_')
            ? 'ipmi'
            : job === 'slurm_exporter'
              ? 'slurm'
              : job === 'bluebanquise_supervision'
                ? 'supervision'
                : null;
      if (kind === null) continue;
      for (const g of parse(text.replace(HEADER, '')) as { targets: string[] }[]) {
        for (const target of g.targets) {
          if (kind === 'node' && target.startsWith('c212:')) continue;
          const query =
            kind === 'ipmi' ? `?module=${jobs[job].params?.module[0]}&target=${target}` : '';
          requests.push({
            job,
            port: ports[kind],
            path: `${kind === 'ipmi' ? '/ipmi' : '/metrics'}${query}`,
            host: target,
          });
        }
      }
    }
    // 487 node (c212 is off) + 64 dcgm + 488 BMCs + slurm + supervision.
    expect(requests).toHaveLength(1041);
    const bad: string[] = [];
    for (let i = 0; i < requests.length; i += 64) {
      await Promise.all(
        requests.slice(i, i + 64).map(async (r) => {
          const s = await status(r.port, r.path, r.host);
          if (s !== 200) bad.push(`${r.job} ${r.host}: ${s}`);
        })
      );
    }
    expect(bad).toEqual([]);
  }, 20_000);
});

describe('render: the scenarios', () => {
  it('every alert a scenario step names is an alerting rule the render loads', () => {
    const loaded = new Set<string>();
    for (const [path, text] of out) {
      if (!path.startsWith('prometheus/rules/')) continue;
      const file = parse(text) as { groups?: { rules?: { alert?: string }[] }[] };
      for (const group of file.groups ?? []) {
        for (const rule of group.rules ?? []) if (rule.alert !== undefined) loaded.add(rule.alert);
      }
    }
    const named = SCENARIOS.flatMap((s) => s.steps.flatMap((st) => st.expect.alert?.name ?? []));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !loaded.has(name))).toEqual([]);
  });
});
