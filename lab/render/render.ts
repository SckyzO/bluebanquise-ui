import { stringify } from 'yaml';
import { renderAlloy } from './alloy';
import { renderAlertmanager } from './alertmanager';
import { renderPrometheus, testTargets, type Inventory } from './prometheus';
import { RenderError, type Reference } from './reference';

export type RenderInput = {
  reference: Reference;
  inventory: Inventory;
  /** The copied prod rules, keyed by file name. */
  prodRules: ReadonlyMap<string, string>;
  /** `lab/config/demo.yml`. */
  demoRules: string;
};

const HEADER =
  "# Rendered by make lab-render from lab/reference/ and the simulator's inventory: do not edit.\n";

const generated = (doc: unknown): string => HEADER + stringify(doc, { lineWidth: 0 });

/** Every file of `lab/.render/`, keyed by its path under that directory. */
export function render(input: RenderInput): Map<string, string> {
  const { reference, inventory, prodRules, demoRules } = input;
  const listed = reference.alerts.additional.map((name) => `${name}.yml`);
  for (const file of listed) {
    if (!prodRules.has(file)) {
      throw new RenderError(
        `prometheus_server_additional_alerts: ${file.slice(0, -4)} has no file in the prod rules`
      );
    }
  }
  for (const file of prodRules.keys()) {
    if (!listed.includes(file)) {
      throw new RenderError(
        `the prod rules hold ${file}, which prometheus_server_additional_alerts does not list`
      );
    }
  }

  const files = new Map<string, string>();
  files.set(
    'compose.yml',
    generated({
      services: {
        site: {
          networks: { default: { aliases: inventory.hosts.map((h) => h.name) } },
          environment: { LAB_PROD_RULES: listed.join(',') },
        },
      },
    })
  );

  const prometheus = renderPrometheus(reference, inventory);
  for (const [dir, targets] of [
    ['prometheus', prometheus.targets],
    // What Prometheus runs on in make lab-test (compose.test.yml).
    ['prometheus-tests', testTargets(prometheus.targets)],
  ] as const) {
    files.set(`${dir}/prometheus.yml`, generated(prometheus.config));
    for (const [job, groups] of targets) {
      files.set(`${dir}/targets/${job}/bb_targets.yml`, generated(groups));
    }
    for (const [file, text] of prodRules) files.set(`${dir}/rules/prod/${file}`, text);
    files.set(`${dir}/rules/bluebanquise.yml`, HEADER + reference.alerts.custom);
    files.set(`${dir}/rules/demo.yml`, demoRules);
  }
  files.set('alertmanager/alertmanager.yml', generated(renderAlertmanager(reference.alertmanager)));
  files.set('alloy/config.alloy', renderAlloy(reference.loki, inventory));
  return files;
}
