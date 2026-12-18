import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const DIR = join(__dirname, '..', 'config', 'rules', 'prod');
const FILES = [
  'cpu.yml',
  'hwmon.yml',
  'ipmi_exporter.yml',
  'memory.yml',
  'prometheus-alert.yml',
  'slurm.yml',
  'up.yml',
];
const BASE_COMMIT = '00f2c4925b4a8130259267f1e3a8960f3fc2c300';
const EXAMPLE_HOSTS = ['wiki.company.local', 'grafana.company.local'];

const blobId = (bytes: Buffer) =>
  createHash('sha1')
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest('hex');

const source = readFileSync(join(DIR, 'SOURCE.md'), 'utf8');
const rows = new Map<string, { commit: string; blob: string }>();
for (const line of source.split('\n')) {
  const m = /^\| `([^`]+)` \| `([0-9a-f]{40})` \| `([0-9a-f]{40})` \|/.exec(line);
  if (m) rows.set(m[1], { commit: m[2], blob: m[3] });
}

const lines = (file: string) => readFileSync(join(DIR, file), 'utf8').split('\n');

describe('the prod rules', () => {
  it('holds exactly the seven files and SOURCE.md', () => {
    expect(readdirSync(DIR).sort()).toEqual(['SOURCE.md', ...FILES]);
    expect([...rows.keys()].sort()).toEqual(FILES);
  });

  it('names the repository they come from', () => {
    expect(source).toContain('SckyzO/alerts_prometheus');
  });

  it.each(FILES)('%s is the copy SOURCE.md describes', (file) => {
    const row = rows.get(file);
    expect(row).toBeDefined();
    expect(blobId(readFileSync(join(DIR, file)))).toBe(row?.blob);
    if (file === 'slurm.yml') {
      expect(row?.commit).not.toBe(BASE_COMMIT);
    } else {
      expect(row?.commit).toBe(BASE_COMMIT);
    }
  });

  it('reads the job gauges of slurm_exporter v1.8.2 by their names', () => {
    const slurm = readFileSync(join(DIR, 'slurm.yml'), 'utf8');
    expect(slurm).toContain('slurm_scheduler_jobs_failed[');
    expect(slurm).toContain('slurm_scheduler_jobs_submitted[');
    expect(slurm).not.toMatch(/slurm_scheduler_jobs_[a-z]+_total/);
  });

  it.each(FILES)('%s holds no address, e-mail or host but the two examples', (file) => {
    for (const line of lines(file)) {
      expect(line).not.toMatch(/\b(\d{1,3}\.){3}\d{1,3}\b/);
      expect(line).not.toMatch(/[\w.+-]+@[\w-]+(\.[\w-]+)+/);
      for (const m of line.matchAll(/[a-z][a-z0-9+.-]*:\/\/([^/\s'"]+)/g)) {
        expect(EXAMPLE_HOSTS).toContain(m[1]);
      }
      const dotted =
        /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(local|lan|internal|intra|corp|home|com|net|org|fr|eu|io)\b/g;
      for (const m of line.matchAll(dotted)) {
        expect(EXAMPLE_HOSTS).toContain(m[0]);
      }
    }
  });

  it.each(FILES)('%s parses into groups of rules', (file) => {
    const doc = parse(readFileSync(join(DIR, file), 'utf8')) as {
      groups: { name: string; rules: unknown[] }[];
    };
    expect(Array.isArray(doc.groups)).toBe(true);
    expect(doc.groups.length).toBeGreaterThan(0);
    for (const g of doc.groups) {
      expect(typeof g.name).toBe('string');
      expect(Array.isArray(g.rules)).toBe(true);
    }
  });
});
