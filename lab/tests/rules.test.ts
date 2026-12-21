import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { beforeAll, describe, expect, it } from 'vitest';
import { promRules, query, resetWorld } from './lab';

// Test 7 of the lab: Prometheus loads the prod rules, evaluates them with no error, the CPU and
// memory recording rules give the series the packs and BBUI read, and HostOutOfMemory holds on the
// baseline's host out of memory alone.

const PROD = new URL('../config/rules/prod/', import.meta.url);
const prodFiles = readdirSync(PROD).filter((f) => f.endsWith('.yml'));

// A poll of 60 s, and the calls around it: more than Vitest's 60 s a test.
const POLL_TIMEOUT = 90_000;

beforeAll(resetWorld);

const series = async (expr: string) => (await query(expr)).map((s) => s.metric.instance).sort();

describe('the prod rules', () => {
  it.each(prodFiles)('%s has its groups loaded', async (file) => {
    const { groups } = parse(readFileSync(new URL(file, PROD), 'utf8')) as {
      groups: { name: string }[];
    };
    const loaded = (await promRules()).groups.filter(
      (g) => g.file === `/etc/prometheus/rules/prod/${file}`
    );
    expect(loaded.map((g) => g.name).sort()).toEqual(groups.map((g) => g.name).sort());
  });

  it.each([
    ['bluebanquise', 'bluebanquise'],
    ['demo', 'demo'],
  ])('%s.yml has its group loaded', async (file, name) => {
    const { groups } = await promRules();
    expect(
      groups.filter((g) => g.file === `/etc/prometheus/rules/${file}.yml`).map((g) => g.name)
    ).toEqual([name]);
  });

  it(
    'evaluates every rule with no error',
    async () => {
      const first = new Map(
        (await promRules()).groups.map((g) => [`${g.file}#${g.name}`, g.lastEvaluation])
      );
      await expect
        .poll(
          async () => {
            const { groups } = await promRules();
            return groups.every(
              (g) =>
                first.has(`${g.file}#${g.name}`) &&
                Date.parse(g.lastEvaluation) > Date.parse(first.get(`${g.file}#${g.name}`) ?? '')
            );
          },
          { timeout: 60_000, interval: 2_000 }
        )
        .toBe(true);
      const bad = (await promRules()).groups.flatMap((g) =>
        g.rules
          .filter((r) => r.health !== 'ok')
          .map((r) => `${g.name}/${r.name}: ${r.health} ${r.lastError ?? ''}`)
      );
      expect(bad).toEqual([]);
    },
    POLL_TIMEOUT
  );
});

describe('the recording rules', () => {
  const infra = [1, 2, 3, 4]
    .map((n) => `login${n}:9100`)
    .concat([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `svc${n}:9100`))
    .sort();

  it.each(['instance:node_cpu_utilization:percent', 'instance:node_load15_per_core:ratio'])(
    '%s gives the logins and the services',
    async (expr) => {
      await expect.poll(() => series(expr), { timeout: 60_000, interval: 2_000 }).toEqual(infra);
    },
    POLL_TIMEOUT
  );

  it(
    "instance:node_memory_used:percent (BBUI's) gives every host but the one not answering",
    async () => {
      await expect
        .poll(async () => (await query('instance:node_memory_used:percent')).length, {
          timeout: 60_000,
          interval: 2_000,
        })
        .toBe(487);
      const hosts = (await query('instance:node_memory_used:percent')).map((s) => s.metric.host);
      expect(hosts).not.toContain('c212');
    },
    POLL_TIMEOUT
  );
});

describe('the memory rules at rest', () => {
  it(
    'HostOutOfMemory holds on c288 alone, warning and critical, pending or firing',
    async () => {
      await expect
        .poll(
          async () =>
            (await query('ALERTS{alertname="HostOutOfMemory"}'))
              .map((s) => `${s.metric.host} ${s.metric.severity}`)
              .sort(),
          { timeout: 60_000, interval: 2_000 }
        )
        .toEqual(['c288 critical', 'c288 warning']);
    },
    POLL_TIMEOUT
  );
});
