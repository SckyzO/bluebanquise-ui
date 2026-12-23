import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GROUPS, INVENTORY } from '../../src/sim/inventory';
import { readReference, RenderError, type Reference } from './reference';
import { renderPrometheus } from './prometheus';

const REAL = join(__dirname, '..', 'reference', 'inventory', 'group_vars', 'all');
const inv = { groups: GROUPS, hosts: INVENTORY };
const ref = readReference(REAL);
const out = renderPrometheus(ref, inv);

type Job = Record<string, unknown>;
const jobs = (out.config.scrape_configs as Job[]).reduce<Record<string, Job>>(
  (acc, j) => ({ ...acc, [String(j.job_name)]: j }),
  {}
);
const count = (re: RegExp) =>
  [...out.targets]
    .filter(([n]) => re.test(n))
    .reduce((s, [, t]) => s + t.flatMap((g) => g.targets).length, 0);
const withRef = (patch: Partial<Reference['prometheus']>): Reference => ({
  ...ref,
  prometheus: { ...ref.prometheus, ...patch },
});

describe('renderPrometheus', () => {
  it('has the 15 jobs, in the role order', () => {
    expect((out.config.scrape_configs as Job[]).map((j) => j.job_name)).toEqual([
      'prometheus_master',
      'alertmanager',
      'slurm_exporter',
      'bluebanquise_supervision',
      'fn_compute_node_exporter',
      'fn_gpu_node_exporter',
      'fn_gpu_dcgm_exporter',
      'fn_management_node_exporter',
      'fn_login_node_exporter',
      'fn_storage_node_exporter',
      'fn_service_node_exporter',
      'ipmi_hw_supermicro_as2125',
      'ipmi_hw_dell_xe8640',
      'ipmi_hw_dell_r660',
      'ipmi_hw_dell_r760xd2',
    ]);
    for (const [name, j] of Object.entries(jobs)) {
      expect(j.file_sd_configs).toEqual([{ files: [`/etc/prometheus/targets/${name}/*.yml`] }]);
      expect(j).not.toHaveProperty('honor_labels');
    }
  });

  it('counts the targets', () => {
    expect(count(/_node_exporter$/)).toBe(488);
    expect(count(/^fn_gpu_dcgm_exporter$/)).toBe(64);
    expect(count(/^ipmi_/)).toBe(488);
  });

  it('labels the targets', () => {
    expect(out.targets.get('fn_compute_node_exporter')).toContainEqual({
      targets: ['c001:9100'],
      labels: { host: 'c001', fn: 'fn_compute', rack: 'r01', cluster: 'atlas' },
    });
    expect(out.targets.get('fn_gpu_dcgm_exporter')).toContainEqual({
      targets: ['g042:9400'],
      labels: { host: 'g042', fn: 'fn_gpu', rack: 'g03', cluster: 'atlas' },
    });
    expect(out.targets.get('ipmi_hw_supermicro_as2125')).toContainEqual({
      targets: ['c129-bmc'],
      labels: { host: 'c129', fn: 'fn_compute', rack: 'r05', cluster: 'atlas' },
    });
    expect(out.targets.get('slurm_exporter')).toEqual([
      { targets: ['mg1:9341'], labels: { cluster: 'atlas' } },
    ]);
    expect(jobs.slurm_exporter.scrape_interval).toBe('30s');
    expect(jobs.prometheus_master.scrape_interval).toBe('30s');
    expect(jobs.bluebanquise_supervision).not.toHaveProperty('scrape_interval');
    expect(out.targets.get('prometheus_master')).toEqual([
      { targets: ['prometheus:9090'], labels: { cluster: 'atlas' } },
    ]);
    expect(out.targets.get('alertmanager')).toEqual([
      { targets: ['alertmanager:9093'], labels: { cluster: 'atlas' } },
    ]);
  });

  it('gives the IPMI jobs their parameters and relabeling', () => {
    const j = jobs.ipmi_hw_dell_r660;
    expect(j.params).toEqual({ module: ['hw_dell_r660'] });
    expect(j.metrics_path).toBe('/ipmi');
    expect(j.scheme).toBe('http');
    const rules = j.relabel_configs as Record<string, unknown>[];
    expect(rules).toHaveLength(3);
    expect(rules[0]).toEqual({ source_labels: ['__address__'], target_label: '__param_target' });
    expect(rules[1]).toEqual({ source_labels: ['__param_target'], target_label: 'instance' });
    expect(rules[2]).toEqual({ target_label: '__address__', replacement: 'mg1:9290' });
  });

  it('writes the global, the alertmanagers and the explicit rule files', () => {
    expect(out.config.global).toEqual({ scrape_interval: '15s', evaluation_interval: '15s' });
    expect(out.config.alerting).toEqual({
      alertmanagers: [{ static_configs: [{ targets: ['alertmanager:9093'] }] }],
    });
    const files = out.config.rule_files as string[];
    expect(files[0]).toBe('/etc/prometheus/rules/prod/up.yml');
    expect(files.slice(-2)).toEqual([
      '/etc/prometheus/rules/bluebanquise.yml',
      '/etc/prometheus/rules/demo.yml',
    ]);
  });

  it('refuses a host with no rack, naming it', () => {
    const hosts = INVENTORY.map((h) => (h.name === 'c017' ? { ...h, rack: null } : h));
    expect(() => renderPrometheus(ref, { ...inv, hosts })).toThrow(/the rack of c017/);
  });

  it('refuses what the inventory or the render cannot serve, naming the variable', () => {
    const groups = {
      ...ref.prometheus.prometheus_exporters_groups_to_scrape,
      fn_nope: [{ name: 'node_exporter', port: 9100 }],
    };
    const bad = withRef({ prometheus_exporters_groups_to_scrape: groups });
    expect(() => renderPrometheus(bad, inv)).toThrow(RenderError);
    expect(() => renderPrometheus(bad, inv)).toThrow(/prometheus_exporters_groups_to_scrape/);
    expect(() =>
      renderPrometheus(withRef({ prometheus_server_scrape_mode: 'static' }), inv)
    ).toThrow(/prometheus_server_scrape_mode/);
    expect(() =>
      renderPrometheus(
        withRef({ prometheus_ipmi_scrape_hardware_groups: [{ name: 'hw_nope' }] }),
        inv
      )
    ).toThrow(/prometheus_ipmi_scrape_hardware_groups/);
    expect(() =>
      renderPrometheus(withRef({ prometheus_target_inventory_labels: ['os'] }), inv)
    ).toThrow(/prometheus_target_inventory_labels/);
  });
});
