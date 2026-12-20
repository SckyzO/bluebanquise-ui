import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GROUPS, INVENTORY } from '../../src/sim/inventory';
import type { InventoryHost } from '../../src/data/model';
import { fnRules, renderAlloy } from './alloy';
import { readReference, RenderError } from './reference';

const REFERENCE = join(__dirname, '..', 'reference', 'inventory', 'group_vars', 'all');
const { loki } = readReference(REFERENCE);

const host = (name: string, group: string): InventoryHost =>
  ({ ...INVENTORY[0], name, group }) as InventoryHost;
const small = {
  groups: GROUPS.filter((g) => ['fn_compute', 'fn_management'].includes(g.id)),
  hosts: [host('c001', 'fn_compute'), host('c002', 'fn_compute'), host('mg1', 'fn_management')],
};

const EXPECTED = `// Rendered by make lab-render from lab/reference/ and the simulator's inventory: do not edit.
// The loki role's config.alloy.j2 (bluebanquise/bluebanquise dfaa2f15db), with the proposed fn
// rules.
// Receive syslog messages forwarded by rsyslog, and push them to Loki
// https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.syslog/

logging {
  level = "warn"
}

loki.source.syslog "syslog" {
  listener {
    address = "0.0.0.0:1514"
    protocol = "tcp"
    labels = { job = "syslog" }
  }
  relabel_rules = loki.relabel.syslog.rules
  forward_to = [loki.write.local.receiver]
}

loki.relabel "syslog" {
  forward_to = []

  rule {
    source_labels = ["__syslog_message_hostname"]
    target_label = "host"
  }
  rule {
    source_labels = ["__syslog_message_app_name"]
    target_label = "app"
  }
  rule {
    source_labels = ["__syslog_message_severity"]
    target_label = "level"
  }

  // Proposed (loki_group_label): one rule per function group of the inventory.
  rule {
    source_labels = ["__syslog_message_hostname"]
    regex = "c001|c002"
    target_label = "fn"
    replacement = "fn_compute"
  }
  rule {
    source_labels = ["__syslog_message_hostname"]
    regex = "mg1"
    target_label = "fn"
    replacement = "fn_management"
  }
}

loki.write "local" {
  endpoint {
    url = "http://loki:3100/loki/api/v1/push"
  }
}
`;

describe('renderAlloy', () => {
  it("is the loki role's config on the reference's variables, with one rule per group", () => {
    expect(renderAlloy(loki, small)).toBe(EXPECTED);
  });
});

describe('fnRules', () => {
  it('puts every host of the simulator in exactly one rule, its own group, as Alloy anchors it', () => {
    const rules = fnRules({ groups: GROUPS, hosts: INVENTORY }).map((r) => ({
      group: r.group,
      pattern: new RegExp(`^(?:${r.regex})$`, 's'),
    }));
    for (const h of INVENTORY) {
      const matching = rules.filter((r) => r.pattern.test(h.name));
      expect(matching.map((r) => r.group)).toEqual([h.group]);
    }
  });

  it('matches whole names only', () => {
    const rules = fnRules(small).map((r) => new RegExp(`^(?:${r.regex})$`, 's'));
    expect(rules.some((r) => r.test('c00'))).toBe(false);
  });

  it('refuses a host name that would need escaping', () => {
    const inventory = { groups: small.groups, hosts: [host('c001.lab', 'fn_compute')] };
    expect(() => fnRules(inventory)).toThrow(RenderError);
    expect(() => fnRules(inventory)).toThrow(
      'host "c001.lab" is not a DNS label: the fn rules would need it escaped'
    );
  });
});
