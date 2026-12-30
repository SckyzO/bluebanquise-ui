import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { advance, host } from '../../src/sim/world';
import { newPlan } from '../../src/store/plans';
import { openDatabase } from '../db/database';
import { createRepository } from '../db/repository';
import { CLUSTER_NOW, planInput, quietWorld } from '../testing/cluster';
import { playedPacks } from '../testing/packs';
import { createSiteWorker } from './site';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('the worker of a site drains the nodes of a plan, and keeps when Slurm answered', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bbui-site-'));
  const passwordFile = join(dir, 'password');
  writeFileSync(passwordFile, 'bbui-pw\n');
  vi.useFakeTimers({ now: CLUSTER_NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const world = quietWorld();
  vi.stubGlobal('fetch', playedPacks(world));
  const db = await openDatabase(
    { engine: 'sqlite', path: join(dir, 'bbui.db') },
    { appVersion: '0.5.0', now: Date.now, log: () => {} }
  );
  const repository = createRepository(db, () => {});
  const plan = newPlan(planInput(CLUSTER_NOW, ['c001'], {}), 'p-1', ['c001'], 'alice', CLUSTER_NOW);
  await repository.write((rows) => rows.addPlan({ ...plan, drainAt: CLUSTER_NOW }));
  const stop = new AbortController();
  const { worker } = createSiteWorker({
    settings: {
      packsUrl: 'http://packs.invalid/webui',
      service: { passwordFile },
      tools: {
        alertmanager: 'http://am.invalid',
        prometheus: 'http://prometheus.invalid',
        loki: null,
        slurmrestd: null,
      },
    },
    config: '{}',
    repository,
    holder: 'here',
    audit: () => {},
    log: () => {},
    stop: stop.signal,
  });
  worker.start();
  await vi.waitFor(() => expect(world.actions).toHaveLength(1));
  // The time of its job.
  advance(world, CLUSTER_NOW + 1000);
  expect(host(world, 'c001').slurm!.reason).toBe('[bbui] PDU swap (plan p-1, alice)');
  expect(await repository.slurmSeen()).toBeGreaterThanOrEqual(CLUSTER_NOW);
  stop.abort();
  await worker.stop();
  await db.close();
  rmSync(dir, { recursive: true, force: true });
});
