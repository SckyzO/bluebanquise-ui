import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { serialize } from './serialize';
import {
  bmcName,
  dcgmMetrics,
  ipmiMetrics,
  nodeExporterMetrics,
  slurmExporterMetrics,
  supervisionExporterMetrics,
} from './serialize/exporters';
import { supervisionGroups } from './serialize/supervision';
import { STEPS } from './steps';
import { createWorld, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

/** Everything the pages and the lab can read of the world, in one text. */
function textOf(w: World): string {
  const hosts = w.hosts.map(({ inv: { name }, console }) => [
    name,
    console,
    nodeExporterMetrics(w, name),
    dcgmMetrics(w, name),
    ipmiMetrics(w, bmcName(name)),
  ]);
  const cluster = [
    slurmExporterMetrics(w),
    supervisionExporterMetrics(w, true),
    supervisionExporterMetrics(w, false),
  ];
  const { entries, claims, plans } = w.bbui;
  return JSON.stringify([
    serialize(w, w.now),
    w.logs,
    supervisionGroups(w),
    { entries, claims, plans },
    hosts,
    cluster,
  ]);
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

// The demo's 488 hosts, which the scenarios, the lab and the wiki's pictures are written against. A
// random number drawn too many moves these hashes, and so does a text or a partition changed with the
// same draws. A change meant for this cluster takes them again, once the two texts are compared.
it(
  'draws the medium cluster the same, at its start and after 300 ticks',
  { timeout: 30_000 },
  () => {
    const w = createWorld(NOW);
    const start = sha(textOf(w));
    for (let i = 1; i <= 300; i++) tick(w, NOW + i * 1000, STEPS);
    expect({ start, later: sha(textOf(w)) }).toEqual({
      start: '32f340b620fb23fb39aeda0adb8c523e523961c20e1bd16beffd0f08923b3f1e',
      later: '3f26f5de7743a4e237eaf3d896a6195a230f964a9f2832cb00d2e523466e58f4',
    });
  }
);
