import { expect, describe, it } from 'vitest';
import { PAGE_CSP } from '../site/http/page-headers';
import { CONTROL, HTTP, call, control, query, resetWorld } from './lab';

// Test 10 of the lab, the control API's reads of Prometheus: the alert of the step last run is
// read from the real Prometheus, pending, with its time left. The lab tests share one site, so
// this one starts from what the last left: logs.test.ts leaves g042's Xid and heat set.

const WAIT = { timeout: 60_000, interval: 1_000 };

describe("the step's alert, from Prometheus", () => {
  it('is pending with a countdown after the Xid step', { timeout: 150_000 }, async () => {
    await resetWorld();
    try {
      // One scrape and one evaluation see the new world.
      await expect
        .poll(() => query('ALERTS{alertname=~"DemoGPU.+", host="g042"}'), WAIT)
        .toEqual([]);

      for (const [path, json] of [
        ['scenario', { id: 'gpu' }],
        ['scenario/next', {}],
        ['scenario/next', {}],
      ] as const) {
        const res = await control(path, json);
        expect(res.status, `${path}: ${await res.clone().text()}`).toBe(200);
      }

      // `for: 10s` with a 15 s evaluation: pending for one evaluation, read every second.
      await expect
        .poll(async () => {
          const res = await fetch(`${CONTROL}/lab/api/step/alert`);
          return ((await res.json()) as { alert: { pending: number } | null }).alert?.pending;
        }, WAIT)
        .toBe(1);

      const res = await control('step/alert');
      const { alert } = (await res.json()) as {
        alert: { name: string; for_s: number; left_s: number; error: string | null };
      };
      expect(alert.name).toBe('DemoGPUXidError');
      expect(alert.for_s).toBe(10);
      expect(alert.left_s).toBeGreaterThanOrEqual(0);
      expect(alert.left_s).toBeLessThanOrEqual(10);
      expect(alert.error).toBeNull();
    } finally {
      await resetWorld();
    }
  });
});

describe('the page, through Apache', () => {
  it('serves index.html with the strict CSP', async () => {
    const res = await call(`${HTTP}/lab/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toBe(PAGE_CSP);
  });

  it('redirects /lab to /lab/', async () => {
    const res = await fetch(`${HTTP}/lab`, { redirect: 'manual' });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toMatch(/\/lab\/$/);
  });

  it('serves main.js as JavaScript', async () => {
    const res = await call(`${HTTP}/lab/main.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  });

  it('answers the links with three nulls: the test profile publishes nothing', async () => {
    const res = await call(`${HTTP}/lab/api/links`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ grafana: null, prometheus: null, alertmanager: null });
  });
});
