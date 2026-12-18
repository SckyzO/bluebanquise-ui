import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { amAlerts, amPost, notificationsSince, resetWorld } from '../lab';

// Test 9 of the lab: the default inhibition holds per host. A critical alert on one host mutes the
// warning of the same alert on that host, not on another. No copied rule gives two severities of one
// alert on two hosts within minutes, so the test sends what Prometheus would, under a name of its own.

beforeAll(resetWorld);

const NAME = 'LabInhibitionCheck';
const GROUP = { alertname: NAME, cluster: 'atlas', rack: 'r02' };
const MINUTE = 60_000;

const shape = (host: string, severity: string, start: number, end: number) => ({
  labels: { alertname: NAME, cluster: 'atlas', rack: 'r02', host, severity },
  annotations: { summary: `${severity} on ${host}` },
  startsAt: new Date(start).toISOString(),
  endsAt: new Date(end).toISOString(),
});

const sent = (start: number, end: number) => [
  shape('c040', 'critical', start, end),
  shape('c040', 'warning', start, end),
  shape('c041', 'warning', start, end),
];

// A poll of 60 s and one of 120 s, one after the other, and the calls around them.
const INHIBIT_TIMEOUT = 210_000;

afterAll(async () => {
  const now = Date.now();
  await amPost(sent(now - MINUTE, now));
});

describe('the default inhibition', () => {
  it(
    'mutes a warning on the host of its critical alert only',
    async () => {
      const t0 = Date.now();
      await amPost(sent(t0, t0 + 10 * MINUTE));

      const states = async () => {
        const alerts = await amAlerts([`alertname="${NAME}"`]);
        const find = (host: string, severity: string) =>
          alerts.find((a) => a.labels.host === host && a.labels.severity === severity);
        return { alerts, find };
      };
      await expect
        .poll(
          async () => {
            const { find } = await states();
            const critical = find('c040', 'critical');
            const muted = find('c040', 'warning');
            const other = find('c041', 'warning');
            return {
              critical: critical?.status.state,
              muted: muted?.status.state,
              mutedBy: muted?.status.inhibitedBy,
              mutedByCritical:
                critical !== undefined && muted?.status.inhibitedBy.join() === critical.fingerprint,
              other: other?.status.state,
              otherBy: other?.status.inhibitedBy,
            };
          },
          { timeout: 60_000, interval: 2_000 }
        )
        .toMatchObject({
          critical: 'active',
          muted: 'suppressed',
          mutedByCritical: true,
          other: 'active',
          otherBy: [],
        });

      await expect
        .poll(
          async () => {
            const got = await notificationsSince(t0);
            // The control API lists the newest first: the first firing notification is the last.
            const first = [...got]
              .reverse()
              .map(
                (n) =>
                  n.notification as {
                    status: string;
                    groupLabels: Record<string, string>;
                    alerts: { labels: Record<string, string> }[];
                  }
              )
              .find(
                (n) =>
                  n.status === 'firing' && JSON.stringify(n.groupLabels) === JSON.stringify(GROUP)
              );
            return (first?.alerts ?? []).map((a) => `${a.labels.host}/${a.labels.severity}`).sort();
          },
          { timeout: 120_000, interval: 3_000 }
        )
        .toEqual(['c040/critical', 'c041/warning']);
    },
    INHIBIT_TIMEOUT
  );
});
