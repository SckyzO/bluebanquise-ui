import { beforeAll, describe, expect, it } from 'vitest';
import { amAlerts, promAlerts, query, resetWorld } from '../lab';

// Test 3 of the lab: a dead BMC. c330 answers on its node exporter and not on its BMC: the four IPMI
// collectors report ipmi_up 0, DemoBMCDown fires for the host, and DemoHostDown does not.

beforeAll(resetWorld);

// A poll of 60 s and one of 90 s, one after the other, and the calls around them.
const BMC_DOWN_TIMEOUT = 180_000;

describe('a dead BMC', () => {
  it(
    'is seen by ipmi_up and by DemoBMCDown, and the host is not down',
    async () => {
      await expect
        .poll(
          async () => {
            const series = await query('ipmi_up{host="c330"}');
            return series.map((s) => s.value[1]);
          },
          { timeout: 60_000, interval: 2_000 }
        )
        .toEqual(['0', '0', '0', '0']);
      const node = await query('up{job="fn_compute_node_exporter",host="c330"}');
      expect(node.map((s) => s.value[1])).toEqual(['1']);

      await expect
        .poll(
          async () => {
            const alerts = await amAlerts(['alertname="DemoBMCDown"', 'host="c330"']);
            return alerts.filter((a) => a.status.state === 'active').length;
          },
          { timeout: 90_000, interval: 3_000 }
        )
        .toBe(1);
      const { alerts } = await promAlerts();
      expect(
        alerts.filter((a) => a.labels.alertname === 'DemoHostDown' && a.labels.host === 'c330')
      ).toEqual([]);
    },
    BMC_DOWN_TIMEOUT
  );
});
