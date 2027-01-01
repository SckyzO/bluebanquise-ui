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

/** What the pages and the lab read of the world as it runs, in one text. */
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

/** What the site gives each host, which never changes: its place, its addresses and its probes. */
const inventoryOf = (w: World): string =>
  JSON.stringify(w.hosts.map(({ inv, checks }) => [inv, checks.merged]));

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

// The demo's 488 hosts, which the scenarios, the lab and the wiki's pictures are written against. A
// random number drawn too many moves these hashes, and so does a text or a partition changed with
// the same draws. The alert rules are not in them. A change meant for this cluster takes them again,
// once the two texts are compared.
it(
  'draws the medium cluster the same, at its start and after 300 ticks',
  { timeout: 30_000 },
  () => {
    const w = createWorld(NOW);
    const inventory = sha(inventoryOf(w));
    const start = sha(textOf(w));
    for (let i = 1; i <= 300; i++) tick(w, NOW + i * 1000, STEPS);
    expect({ inventory, start, later: sha(textOf(w)) }).toEqual({
      inventory: '8e794fdc80006b0f3ff4e93bd41eb7adf43189755f657bdd66b763e7c4e3e07d',
      start: 'd782fd57c3d10b0bdabccf6690c9c01f7fce6af67f6d9e8cf9e9aebfcb937096',
      later: '2218fb44a05b0d24d7cc3d35684a7106dd8c4a65635d23a14c000885a47c9cbe',
    });
  }
);
