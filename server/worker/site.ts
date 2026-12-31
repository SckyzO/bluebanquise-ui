// The worker of a live site, from its settings.
import { readFileSync } from 'node:fs';
import { alertRulesOf } from '../../src/data/alertRules';
import type { Repository } from '../db/repository';
import type { WorkerMetrics } from '../http/metrics';
import type { LiveSettings } from '../settings';
import { createClaimStep } from './claims';
import { createFirstSeenStep } from './firstSeen';
import { createLease } from './lease';
import { createPackClient } from './packs';
import { createPlanStep } from './plans';
import { createReads, SOURCES } from './reads';
import { createSlurmSeenStep } from './slurmSeen';
import { createWorker, type Worker } from './worker';

type Deps = {
  settings: Pick<LiveSettings, 'packsUrl' | 'tools'> & {
    service: NonNullable<LiveSettings['service']>;
  };
  /** The text of the site's `config.json`. */
  config: string;
  repository: Repository;
  /** Names this start of the server, and no other. */
  holder: string;
  audit(line: string): void;
  log(line: string): void;
  /** Gives up the calls under way. */
  stop: AbortSignal;
};

export function createSiteWorker(deps: Deps): { worker: Worker; metrics(): WorkerMetrics } {
  const { settings, config, repository, holder, audit, log, stop } = deps;
  const now = () => Date.now();
  const { rules, problems } = alertRulesOf(config);
  for (const problem of problems) {
    // Some name the file itself.
    log(problem.startsWith('config.json') ? problem : `config.json: ${problem}`);
  }
  const lease = createLease({ repository, holder, now });
  const packs = createPackClient({
    packsUrl: settings.packsUrl,
    service: settings.service,
    fetch,
    readFile: (path) => readFileSync(path, 'utf8'),
    // A clock set back must not make the wait after a refused login longer.
    now: () => performance.now(),
    timeOfDay: now,
    mayWrite: () => lease.fresh(),
    log,
    stop,
  });
  const { alertmanager, prometheus } = settings.tools;
  const reads = createReads({ packs, alertmanager, prometheus, fetch, rules, now, log, stop });
  const worker = createWorker({
    lease,
    reads,
    steps: [
      createClaimStep({ lease, repository, now, audit }),
      createSlurmSeenStep({ lease, answeredAt: reads.slurmAnsweredAt }),
      createPlanStep({ lease, repository, packs, pack: reads.pack, now, audit, log, stop }),
      // The last: its lists may be slow to come, and only the next tick waits for them.
      createFirstSeenStep({ lease, repository, fault: packs.fault, now, log, stop }),
    ],
    fault: () => packs.fault(),
    now,
    after(ms, run) {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    log,
  });
  return {
    worker,
    metrics() {
      const { leader, lastTick } = worker.state();
      const errors = reads.errors();
      // A 0 from the start: a counter that appears with its first error has no increase to show.
      return {
        leader,
        lastTick,
        readErrors: SOURCES.map((source) => [source, errors.get(source) ?? 0]),
      };
    },
  };
}
