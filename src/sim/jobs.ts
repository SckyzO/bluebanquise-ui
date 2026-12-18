// Action jobs and the AUDIT lines of the pack APIs. A job runs host by host on the world clock; the
// AUDIT line is the one every write action prints to the journal of its pack.
import type { ActionJob } from '../data/model';
import { fold } from '../data/nodeset';
import { uuid, uuidFromSix } from './rng';
import { after, host, pushJournal, type SimHost, type World } from './world';

interface JobSpec {
  pack: ActionJob['pack'];
  action: string;
  hosts: string[];
  /** Who asked for it. */
  by: string;
  reason?: string;
  /**
   * Time between two batches of hosts, in ms. 0 runs every host at once, at the call: for an
   * action the pack answers at once.
   */
  stepMs: number;
  /** Hosts done by each batch. */
  parallel: number;
  perHost: (h: SimHost) => { ok: boolean; detail: string };
}

/**
 * Starts a job, newest first in the world, within the jobs cap. Each batch runs `perHost` on its
 * hosts when it is due; the job ends when the last host is done: success when every host is ok.
 */
export function startJob(w: World, spec: JobSpec): ActionJob {
  if (spec.hosts.length === 0 || !(spec.parallel >= 1)) {
    throw new RangeError('A job needs a host, and a batch of at least one host');
  }
  const job: ActionJob = {
    // Every pack names its jobs with uuid.uuid4. The id of an Operation job draws 33 numbers of the
    // world, the others 6: the scenarios are written against what the world draws next.
    id: spec.pack === 'operation' ? uuid(w.rand) : uuidFromSix(w.rand),
    pack: spec.pack,
    action: spec.action,
    hosts: [...spec.hosts],
    by: spec.by,
    reason: spec.reason ?? '',
    state: 'running',
    started: w.now,
    ended: null,
    done: 0,
    results: {},
  };
  w.actions.unshift(job);
  if (w.actions.length > w.caps.actions) w.actions.length = w.caps.actions;

  const run = (batch: string[]) => {
    for (const name of batch) {
      job.results[name] = spec.perHost(host(w, name));
      job.done++;
    }
    if (job.done === job.hosts.length) {
      job.state = Object.values(job.results).every((r) => r.ok) ? 'success' : 'failed';
      job.ended = w.now;
    }
  };
  for (let i = 0; i * spec.parallel < job.hosts.length; i++) {
    const batch = job.hosts.slice(i * spec.parallel, (i + 1) * spec.parallel);
    if (spec.stepMs === 0) run(batch);
    else after(w, spec.stepMs * (i + 1), () => run(batch));
  }
  return job;
}

// A value quoted as JSON, as Python's json.dumps writes it: everything but ASCII stays readable,
// the rest is escaped, so no text can write a fake second line.
const quote = (value: string) =>
  JSON.stringify(value).replace(
    /[\u0080-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

interface AuditEntry {
  user: string;
  pack: ActionJob['pack'];
  /** `maintenance.start`, `acknowledge`… */
  action: string;
  hosts: string[];
  /** `ok` (done) or `failed` (refused by the pack: not in maintenance…). */
  result: 'ok' | 'failed';
  message: string;
}

/**
 * Writes the AUDIT line of a write action to the journal: webui_auth.audit of the packs. Its `job`
 * is the X-BlueBanquise-Job header of the request, which Automation sends and BBUI does not: empty.
 */
export function audit(w: World, e: AuditEntry): void {
  const line = [
    `user=${quote(e.user)}`,
    `pack=${quote(e.pack)}`,
    `action=${quote(e.action)}`,
    `hosts=${quote(fold(e.hosts))}`,
    `result=${quote(e.result)}`,
    'job=""',
    `message=${quote(e.message)}`,
  ].join(' ');
  pushJournal(w, e.pack, `AUDIT ${line}`);
}

/** The hosts among these that a running job of the pack holds. */
export function busyHosts(w: World, pack: ActionJob['pack'], hosts: string[]): string[] {
  return hosts.filter((name) =>
    w.actions.some((j) => j.pack === pack && j.state === 'running' && j.hosts.includes(name))
  );
}

/**
 * What the pack APIs do before they start a job: refuse a request for a host a running job of the
 * pack holds, with the AUDIT line of a refused request. `action` is the AUDIT action. Throws.
 */
export function refuseIfBusy(
  w: World,
  pack: ActionJob['pack'],
  action: string,
  hosts: string[],
  user: string
): void {
  const busy = busyHosts(w, pack, hosts);
  if (busy.length === 0) return;
  const message = `Already in a running job, wait for its end: ${fold(busy)}`;
  audit(w, { user, pack, action, hosts, result: 'failed', message });
  throw new Error(message);
}
