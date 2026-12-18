import { beforeAll, describe, expect, it } from 'vitest';
import { expand } from '../../../src/data/nodeset';
import { amAlerts, control, notificationsSince, query, resetWorld } from '../lab';

// Test 2 of the lab: an alert travels the real chain. The rack scenario powers r05 off: Prometheus
// fires DemoHostDown for its 32 hosts, Alertmanager mutes their BlueBanquiseHostError and DemoBMCDown,
// the webhook gets one notification for the rack, and once the power is back the alerts resolve and
// HostSystemReboot fires.

beforeAll(resetWorld);

const RACK = expand('c[129-160]');
const GROUP = { alertname: 'DemoHostDown', cluster: 'atlas', rack: 'r05' };

// Five polls one after the other, 90 + 150 + 150 + 90 + 150 = 630 s at worst, and the calls around them.
const RACK_TIMEOUT = 660_000;

async function write(path: string, json: unknown): Promise<void> {
  const res = await control(path, json);
  expect(res.status, `${path}: ${await res.clone().text()}`).toBe(200);
}

const sorted = (names: string[]) => [...names].sort();

async function hostDown() {
  const alerts = await amAlerts(['alertname="DemoHostDown"']);
  return alerts.filter((a) => a.status.state === 'active');
}

/** The firing notifications for the rack's group since `t0`, the oldest first: the hosts of each. */
async function rackNotifications(t0: number): Promise<string[][]> {
  const got = await notificationsSince(t0);
  // The control API lists the newest first.
  return [...got]
    .reverse()
    .map(
      (n) =>
        n.notification as {
          status: string;
          groupLabels: Record<string, string>;
          alerts: { labels: Record<string, string> }[];
        }
    )
    .filter((n) => n.status === 'firing' && JSON.stringify(n.groupLabels) === JSON.stringify(GROUP))
    .map((n) => sorted(n.alerts.map((a) => a.labels.host ?? '')));
}

describe('an alert travels the real chain', () => {
  it(
    'goes from a rack losing power to one notification, and back',
    async () => {
      // 1. The rack goes.
      const state = (await (await control('state')).json()) as { now: number };
      const t0 = state.now;
      await write('scenario', { id: 'rack' });
      await write('scenario/next', {});

      // 2. One alert per host.
      await expect
        .poll(
          async () => {
            const alerts = await hostDown();
            const inRack = alerts.filter((a) => a.labels.rack === 'r05');
            return {
              rack: sorted(inRack.map((a) => a.labels.host ?? '')),
              demo: inRack.every((a) => a.labels.demo === 'true'),
              others: sorted(
                alerts.filter((a) => a.labels.rack !== 'r05').map((a) => a.labels.host ?? '')
              ),
            };
          },
          { timeout: 90_000, interval: 3_000 }
        )
        .toEqual({ rack: RACK, demo: true, others: ['c212'] });
      const byHost = new Map((await hostDown()).map((a) => [a.labels.host, a.fingerprint]));

      // 3. Inhibited by their host's DemoHostDown.
      await expect
        .poll(
          async () => {
            const wrong: string[] = [];
            for (const name of ['BlueBanquiseHostError', 'DemoBMCDown']) {
              const alerts = await amAlerts([`alertname="${name}"`]);
              for (const host of RACK) {
                const alert = alerts.find((a) => a.labels.host === host);
                const down = byHost.get(host);
                if (
                  alert === undefined ||
                  alert.status.state !== 'suppressed' ||
                  down === undefined ||
                  !alert.status.inhibitedBy.includes(down)
                ) {
                  wrong.push(`${name} ${host}: ${alert?.status.state ?? 'missing'}`);
                }
              }
            }
            return wrong;
          },
          { timeout: 150_000, interval: 3_000 }
        )
        .toEqual([]);

      // 4. The first notification, with the 32 hosts.
      await expect
        .poll(async () => (await rackNotifications(t0))[0] ?? [], {
          timeout: 150_000,
          interval: 3_000,
        })
        .toEqual(RACK);

      // 5. Power back: step 2, then step 3. The one notification is still the only firing one.
      await write('scenario/next', {});
      await write('scenario/next', {});
      expect(await rackNotifications(t0)).toEqual([RACK]);

      // 6. Resolved.
      await expect
        .poll(async () => (await hostDown()).filter((a) => a.labels.rack === 'r05').length, {
          timeout: 90_000,
          interval: 3_000,
        })
        .toBe(0);

      // 7. Rebooted: the 32 hosts' boot time is new.
      await expect
        .poll(
          async () => {
            const series = await query('ALERTS{alertname="HostSystemReboot",alertstate="firing"}');
            return sorted(series.map((s) => s.metric.instance ?? ''));
          },
          { timeout: 150_000, interval: 3_000 }
        )
        .toEqual(sorted(RACK.map((h) => `${h}:9100`)));
    },
    RACK_TIMEOUT
  );
});
