import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LAB_INHIBIT, LAB_RECEIVER, renderAlertmanager } from './alertmanager';
import { readReference } from './reference';

const REAL = join(__dirname, '..', 'reference', 'inventory', 'group_vars', 'all');
const raw = readReference(REAL).alertmanager;

describe('renderAlertmanager', () => {
  const before = structuredClone(raw);
  const out = renderAlertmanager(raw);

  it('routes to the lab webhook, with the lab timings and the reference grouping', () => {
    expect(out.route).toMatchObject({
      receiver: 'lab-webhook',
      group_by: ['alertname', 'cluster', 'rack'],
      group_wait: '45s',
      group_interval: '1m',
      repeat_interval: '3h',
    });
  });

  it('replaces the receivers by the webhook', () => {
    expect(out.receivers).toEqual([LAB_RECEIVER]);
    expect(LAB_RECEIVER.webhook_configs[0].url).toBe('http://site:8081/lab/api/alertmanager');
  });

  it("keeps the reference's inhibitions and adds the lab's after them", () => {
    const rules = out.inhibit_rules as Record<string, unknown>[];
    expect(rules).toHaveLength(3);
    expect(rules.slice(0, 2)).toEqual(raw.inhibit_rules);
    expect(rules[2]).toEqual(LAB_INHIBIT);
    expect(rules[0].equal).toEqual(['alertname', 'cluster', 'service', 'host']);
  });

  it('keeps the reference global settings and does not change its input', () => {
    expect(out.global).toEqual(raw.global);
    expect(raw).toEqual(before);
  });
});
