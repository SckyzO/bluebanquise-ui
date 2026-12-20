import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, type ScalarTag } from 'yaml';

/** A reference file or variable that the render cannot use: the message names it. */
export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RenderError';
  }
}

/** Ansible's `!unsafe` reads as the string it holds. */
export const UNSAFE: ScalarTag = { tag: '!unsafe', resolve: (text) => text };

export type Exporter = { name: string; port: number };
export type SingleExporter = {
  name: string;
  address: string;
  port: number;
  scrape_interval?: string;
};

export type PrometheusVars = {
  prometheus_server_configuration_global: Record<string, unknown>;
  prometheus_server_prometheus_host: string;
  prometheus_server_alertmanager_host: string;
  prometheus_server_ipmi_exporter_host: string;
  prometheus_server_scrape_mode: string;
  prometheus_server_scrape_alertmanager: boolean;
  prometheus_additional_labels: Record<string, string>;
  prometheus_target_inventory_labels: string[];
  prometheus_exporters_to_scrape: SingleExporter[];
  prometheus_exporters_groups_to_scrape: Record<string, Exporter[]>;
  prometheus_ipmi_scrape_hardware_groups: { name: string }[];
};

export type Reference = {
  prometheus: PrometheusVars;
  alerts: { additional: string[]; custom: string };
  alertmanager: Record<string, unknown>;
  loki: {
    loki_syslog_ip: string;
    loki_syslog_port: number;
    loki_ip: string;
    loki_port: number;
    loki_group_label: string;
  };
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number';
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isArrayOf =
  <T>(item: (v: unknown) => v is T) =>
  (v: unknown): v is T[] =>
    Array.isArray(v) && v.every(item);
const isRecordOf =
  <T>(item: (v: unknown) => v is T) =>
  (v: unknown): v is Record<string, T> =>
    isObject(v) && Object.values(v).every(item);
const isExporter = (v: unknown): v is Exporter =>
  isObject(v) && isString(v.name) && isNumber(v.port);
const isSingleExporter = (v: unknown): v is SingleExporter =>
  isExporter(v) &&
  isString((v as Record<string, unknown>).address) &&
  ['string', 'undefined'].includes(typeof (v as Record<string, unknown>).scrape_interval);
const isNamed = (v: unknown): v is { name: string } => isObject(v) && isString(v.name);

const load = (dir: string, file: string): Record<string, unknown> => {
  const path = join(dir, file);
  let doc: unknown;
  try {
    doc = parse(readFileSync(path, 'utf8'), { version: '1.1', customTags: [UNSAFE] });
  } catch (e) {
    throw new RenderError(`${path}: ${(e as Error).message}`);
  }
  if (!isObject(doc)) throw new RenderError(`${path}: expected a mapping of variables`);
  return doc;
};

const variable = <T>(
  vars: Record<string, unknown>,
  file: string,
  name: string,
  check: (v: unknown) => v is T
): T => {
  const v = vars[name];
  if (v === undefined) throw new RenderError(`${file}: ${name} is missing`);
  if (!check(v)) throw new RenderError(`${file}: ${name} has the wrong type`);
  return v;
};

/** Reads the reference's inventory variables, `group_vars/all/`, as Ansible reads YAML 1.1. */
export function readReference(dir: string): Reference {
  const p = load(dir, 'prometheus.yml');
  const a = load(dir, 'prometheus_alerts.yml');
  const f = 'prometheus.yml';
  const prometheus: PrometheusVars = {
    prometheus_server_configuration_global: variable(
      p,
      f,
      'prometheus_server_configuration_global',
      isObject
    ),
    prometheus_server_prometheus_host: variable(
      p,
      f,
      'prometheus_server_prometheus_host',
      isString
    ),
    prometheus_server_alertmanager_host: variable(
      p,
      f,
      'prometheus_server_alertmanager_host',
      isString
    ),
    prometheus_server_ipmi_exporter_host: variable(
      p,
      f,
      'prometheus_server_ipmi_exporter_host',
      isString
    ),
    prometheus_server_scrape_mode: variable(p, f, 'prometheus_server_scrape_mode', isString),
    prometheus_server_scrape_alertmanager: variable(
      p,
      f,
      'prometheus_server_scrape_alertmanager',
      isBoolean
    ),
    prometheus_additional_labels: variable(
      p,
      f,
      'prometheus_additional_labels',
      isRecordOf(isString)
    ),
    prometheus_target_inventory_labels: variable(
      p,
      f,
      'prometheus_target_inventory_labels',
      isArrayOf(isString)
    ),
    prometheus_exporters_to_scrape: variable(
      p,
      f,
      'prometheus_exporters_to_scrape',
      isArrayOf(isSingleExporter)
    ),
    prometheus_exporters_groups_to_scrape: variable(
      p,
      f,
      'prometheus_exporters_groups_to_scrape',
      isRecordOf(isArrayOf(isExporter))
    ),
    prometheus_ipmi_scrape_hardware_groups: variable(
      p,
      f,
      'prometheus_ipmi_scrape_hardware_groups',
      isArrayOf(isNamed)
    ),
  };
  const fa = 'prometheus_alerts.yml';
  const m = load(dir, 'alertmanager.yml');
  const l = load(dir, 'loki.yml');
  const fl = 'loki.yml';
  return {
    prometheus,
    alerts: {
      additional: variable(a, fa, 'prometheus_server_additional_alerts', isArrayOf(isString)),
      custom: variable(a, fa, 'prometheus_server_custom_alerts', isString),
    },
    alertmanager: variable(
      m,
      'alertmanager.yml',
      'prometheus_server_alertmanager_raw_configuration',
      isObject
    ),
    loki: {
      loki_syslog_ip: variable(l, fl, 'loki_syslog_ip', isString),
      loki_syslog_port: variable(l, fl, 'loki_syslog_port', isNumber),
      loki_ip: variable(l, fl, 'loki_ip', isString),
      loki_port: variable(l, fl, 'loki_port', isNumber),
      loki_group_label: variable(l, fl, 'loki_group_label', isString),
    },
  };
}
