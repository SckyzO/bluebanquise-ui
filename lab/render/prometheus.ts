import type { Group } from '../../src/sim/inventory';
import { required } from '../../src/data/inventoryFacts';
import type { InventoryHost } from '../../src/data/model';
import { bmcName } from '../../src/sim/serialize/exporters';
import { RenderError, type Reference } from './reference';

export type Inventory = { groups: readonly Group[]; hosts: readonly InventoryHost[] };
export type TargetGroup = { targets: string[]; labels: Record<string, string> };

const INVENTORY_LABELS: Record<string, (h: InventoryHost) => string> = {
  host: (h) => h.name,
  fn: (h) => h.group,
  rack: (h) => required(h.rack, `the rack of ${h.name}`),
};

const fileSd = (job: string) => [{ files: [`/etc/prometheus/targets/${job}/*.yml`] }];

/** Renders `prometheus.yml` and the file_sd targets of each job, from the reference and the inventory. */
export function renderPrometheus(
  ref: Reference,
  inv: Inventory
): { config: Record<string, unknown>; targets: Map<string, TargetGroup[]> } {
  const v = ref.prometheus;
  if (v.prometheus_server_scrape_mode !== 'file_sd') {
    throw new RenderError(
      `prometheus_server_scrape_mode: "${v.prometheus_server_scrape_mode}" is not supported, only file_sd`
    );
  }
  const labelFns = v.prometheus_target_inventory_labels.map((name) => {
    const fn = INVENTORY_LABELS[name];
    if (!fn) {
      throw new RenderError(
        `prometheus_target_inventory_labels: "${name}" is not an inventory label (host, fn, rack)`
      );
    }
    return [name, fn] as const;
  });
  const extra = v.prometheus_additional_labels;
  const hostLabels = (h: InventoryHost): Record<string, string> => ({
    ...Object.fromEntries(labelFns.map(([name, fn]) => [name, fn(h)])),
    ...extra,
  });

  const jobs: Record<string, unknown>[] = [];
  const targets = new Map<string, TargetGroup[]>();
  const addJob = (name: string, groups: TargetGroup[], rest: Record<string, unknown> = {}) => {
    jobs.push({ job_name: name, ...rest, file_sd_configs: fileSd(name) });
    targets.set(name, groups);
  };
  const single = (target: string): TargetGroup[] => [{ targets: [target], labels: { ...extra } }];

  addJob('prometheus_master', single(`${v.prometheus_server_prometheus_host}:9090`), {
    scrape_interval: '30s',
  });
  if (v.prometheus_server_scrape_alertmanager) {
    addJob('alertmanager', single(`${v.prometheus_server_alertmanager_host}:9093`));
  }
  for (const e of v.prometheus_exporters_to_scrape) {
    addJob(
      e.name,
      single(`${e.address}:${e.port}`),
      e.scrape_interval ? { scrape_interval: e.scrape_interval } : {}
    );
  }

  const groupIds = new Set(inv.groups.map((g) => g.id));
  for (const [group, exporters] of Object.entries(v.prometheus_exporters_groups_to_scrape)) {
    if (!groupIds.has(group)) {
      throw new RenderError(
        `prometheus_exporters_groups_to_scrape: the inventory has no group ${group}`
      );
    }
    const hosts = inv.hosts.filter((h) => h.group === group);
    for (const e of exporters) {
      addJob(
        `${group}_${e.name}`,
        hosts.map((h) => ({ targets: [`${h.name}:${e.port}`], labels: hostLabels(h) }))
      );
    }
  }

  const hwIds = new Set(inv.hosts.map((h) => h.hw));
  for (const { name: hw } of v.prometheus_ipmi_scrape_hardware_groups) {
    if (!hwIds.has(hw)) {
      throw new RenderError(
        `prometheus_ipmi_scrape_hardware_groups: the inventory has no hardware group ${hw}`
      );
    }
    addJob(
      `ipmi_${hw}`,
      inv.hosts
        .filter((h) => h.hw === hw)
        .map((h) => ({ targets: [bmcName(h.name)], labels: hostLabels(h) })),
      {
        params: { module: [hw] },
        metrics_path: '/ipmi',
        scheme: 'http',
        relabel_configs: [
          { source_labels: ['__address__'], target_label: '__param_target' },
          { source_labels: ['__param_target'], target_label: 'instance' },
          {
            target_label: '__address__',
            replacement: `${v.prometheus_server_ipmi_exporter_host}:9290`,
          },
        ],
      }
    );
  }

  return {
    config: {
      global: v.prometheus_server_configuration_global,
      alerting: {
        alertmanagers: [
          { static_configs: [{ targets: [`${v.prometheus_server_alertmanager_host}:9093`] }] },
        ],
      },
      rule_files: [
        ...ref.alerts.additional.map((n) => `/etc/prometheus/rules/prod/${n}.yml`),
        '/etc/prometheus/rules/bluebanquise.yml',
        '/etc/prometheus/rules/demo.yml',
      ],
      scrape_configs: jobs,
    },
    targets,
  };
}

/**
 * The node target of a host and the BMC target of another that have no `host` label in the lab
 * tests, as on a site of today: only `instance` names them. No other lab test reads these two.
 */
const NO_HOST_LABEL = ['c020:9100', 'c200-bmc'];

/** The targets of `renderPrometheus` for the lab tests. */
export function testTargets(
  targets: ReadonlyMap<string, TargetGroup[]>
): Map<string, TargetGroup[]> {
  const withoutHost = (group: TargetGroup): TargetGroup => {
    if (!group.targets.some((target) => NO_HOST_LABEL.includes(target))) return group;
    const labels = Object.entries(group.labels).filter(([name]) => name !== 'host');
    return { ...group, labels: Object.fromEntries(labels) };
  };
  return new Map([...targets].map(([job, groups]) => [job, groups.map(withoutHost)]));
}
