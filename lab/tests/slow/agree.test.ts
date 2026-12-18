import { beforeAll, describe, expect, it } from 'vitest';
import { call, control, HTTP, PASSWORDS, query, resetWorld } from '../lab';

// Test 8 of the lab: the world and the chain agree. The hosts the world says do not answer are the
// hosts for which Prometheus fires DemoHostDown, at the baseline, with a host powered off, and once
// it is back.

beforeAll(resetWorld);

// Five polls one after the other, 60 + 60 + 60 + 90 + 90 = 360 s at worst, and the calls around them.
const AGREE_TIMEOUT = 400_000;

async function notAnswering(): Promise<string[]> {
  const res = await control('expected');
  if (res.status !== 200) throw new Error(`expected: ${res.status}`);
  const { not_answering } = (await res.json()) as { not_answering: string[] };
  return [...not_answering].sort();
}

async function firing(): Promise<string[]> {
  const series = await query('ALERTS{alertname="DemoHostDown",alertstate="firing"}');
  return series.map((s) => s.metric.host ?? '').sort();
}

async function power(host: string, action: 'on' | 'off'): Promise<void> {
  const res = await call(`${HTTP}/webui/operation/api/power`, {
    method: 'POST',
    user: 'jdoe',
    password: PASSWORDS.jdoe,
    json: { hosts: host, action },
  });
  expect(res.status, `power ${action} ${host}: ${await res.clone().text()}`).toBe(202);
}

describe('the world and the chain', () => {
  it(
    'agree on the hosts that do not answer',
    async () => {
      await expect.poll(firing, { timeout: 60_000, interval: 3_000 }).toEqual(['c212']);
      expect(await notAnswering()).toEqual(['c212']);

      await power('c001', 'off');
      await expect
        .poll(notAnswering, { timeout: 60_000, interval: 3_000 })
        .toEqual(['c001', 'c212']);
      await expect.poll(firing, { timeout: 60_000, interval: 3_000 }).toEqual(['c001', 'c212']);

      await power('c001', 'on');
      // Off until the job's batch, then booting: not answering yet.
      expect(await notAnswering()).toContain('c001');
      await expect.poll(notAnswering, { timeout: 90_000, interval: 3_000 }).toEqual(['c212']);
      await expect.poll(firing, { timeout: 90_000, interval: 3_000 }).toEqual(['c212']);
    },
    AGREE_TIMEOUT
  );
});
