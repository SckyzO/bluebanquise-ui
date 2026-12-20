// Alloy's config, from the loki role's config.alloy.j2 and the proposed fn label.
import type { Group } from '../../src/sim/inventory';
import type { Inventory } from './prometheus';
import { RenderError, type Reference } from './reference';

const DNS_LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i;

/** One relabel rule per function group that has hosts: the hosts' names as one regex. */
export function fnRules(inventory: Inventory): { group: string; regex: string }[] {
  const names = new Map<string, string[]>();
  for (const host of inventory.hosts) {
    if (!DNS_LABEL.test(host.name)) {
      throw new RenderError(
        `host "${host.name}" is not a DNS label: the fn rules would need it escaped`
      );
    }
    names.set(host.group, [...(names.get(host.group) ?? []), host.name]);
  }
  return inventory.groups
    .filter((g: Group) => names.has(g.id))
    .map((g) => ({ group: g.id, regex: (names.get(g.id) as string[]).join('|') }));
}

/** The role's `config.alloy.j2` on the loki variables, with one `fn` rule per function group. */
export function renderAlloy(loki: Reference['loki'], inventory: Inventory): string {
  const rules = fnRules(inventory).flatMap(({ group, regex }) => [
    '  rule {',
    '    source_labels = ["__syslog_message_hostname"]',
    `    regex = "${regex}"`,
    `    target_label = "${loki.loki_group_label}"`,
    `    replacement = "${group}"`,
    '  }',
  ]);
  return (
    [
      "// Rendered by make lab-render from lab/reference/ and the simulator's inventory: do not edit.",
      "// The loki role's config.alloy.j2 (bluebanquise/bluebanquise dfaa2f15db), with the proposed fn",
      '// rules.',
      '// Receive syslog messages forwarded by rsyslog, and push them to Loki',
      '// https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.syslog/',
      '',
      'logging {',
      '  level = "warn"',
      '}',
      '',
      'loki.source.syslog "syslog" {',
      '  listener {',
      `    address = "${loki.loki_syslog_ip}:${loki.loki_syslog_port}"`,
      '    protocol = "tcp"',
      '    labels = { job = "syslog" }',
      '  }',
      '  relabel_rules = loki.relabel.syslog.rules',
      '  forward_to = [loki.write.local.receiver]',
      '}',
      '',
      'loki.relabel "syslog" {',
      '  forward_to = []',
      '',
      '  rule {',
      '    source_labels = ["__syslog_message_hostname"]',
      '    target_label = "host"',
      '  }',
      '  rule {',
      '    source_labels = ["__syslog_message_app_name"]',
      '    target_label = "app"',
      '  }',
      '  rule {',
      '    source_labels = ["__syslog_message_severity"]',
      '    target_label = "level"',
      '  }',
      '',
      '  // Proposed (loki_group_label): one rule per function group of the inventory.',
      ...rules,
      '}',
      '',
      'loki.write "local" {',
      '  endpoint {',
      `    url = "http://${loki.loki_ip}:${loki.loki_port}/loki/api/v1/push"`,
      '  }',
      '}',
    ].join('\n') + '\n'
  );
}
