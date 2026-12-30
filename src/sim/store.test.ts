import { expect } from 'vitest';
import {
  planContract,
  silenceLinkContract,
  storeContract,
  type PlanHarness,
  type SilenceLinkHarness,
} from '../store/contract';
import { silence } from './alerts';
import { missPlan } from './planner';
import { simStore } from './store';
import { createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// A fresh world for each case.
function harness() {
  const w = createWorld(NOW);
  // The seeded store's entries, claims and plans name these nodes: the suite writes on others.
  const { entries, claims, plans } = w.bbui;
  const named = new Set([...entries, ...claims, ...plans].flatMap((x) => x.hosts));
  const unnamed = w.hosts.filter((h) => !named.has(h.inv.name));
  const free = unnamed.filter((h) => h.slurm !== null).map((h) => h.inv.name);
  const notSlurm = unnamed.find((h) => h.slurm === null)?.inv.name;
  expect(free.length).toBeGreaterThanOrEqual(3);
  if (notSlurm === undefined) throw new Error('The baseline names every node outside Slurm.');
  expect(w.byName.has('c999')).toBe(false);
  return {
    now: () => w.now,
    as: (who) => simStore(w, who),
    free: free.slice(0, 3),
    notSlurm,
    unknown: 'c999',
    miss: (id) => missPlan(w, id),
    silence: (hosts) =>
      silence(w, { hosts, endsAt: w.now + 3_600_000, comment: 'contract' }, 'jdoe'),
  } satisfies PlanHarness & SilenceLinkHarness;
}

storeContract('the simulated store', harness);
planContract('the plans of the simulated store', harness);
silenceLinkContract('the silence links of the simulated store', harness);
