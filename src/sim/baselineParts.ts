// What the first states of the three clusters are made with.
import type { ActionJob, ClusterEvent } from '../data/model';
import { uuidFromSix } from './rng';
import { probePass } from './supervision';
import { host, pushEvent, type SimAction, type SimAlert, type World } from './world';

export const supervisionEvent = (
  host: string,
  kind: ClusterEvent['kind'],
  text: string,
  user: string,
  ts: number
): Omit<ClusterEvent, 'id'> => ({ ts, host, src: 'supervision', kind, text, user });

/** The probe passes fail on these probes since `since`: the error is latched. */
export function latch(w: World, name: string, failed: Record<string, string>, since: number): void {
  const h = host(w, name);
  h.faults = Object.fromEntries(Object.entries(failed).filter(([n]) => n !== 'check_bmc'));
  h.sup.failed = failed;
  h.sup.latched = true;
  const text = `Failed: ${Object.keys(failed).join(', ')}`;
  pushEvent(w, supervisionEvent(name, 'Error', text, 'supervision', since));
}

/**
 * Latches what the power of the host makes a pass fail on, since `since`. It is no fault of the host:
 * its probes pass again once the power is back. No on_fail runs.
 */
export function latchPower(
  w: World,
  name: string,
  power: World['hosts'][number]['power'],
  since: number
): void {
  const h = host(w, name);
  const { last } = h.sup;
  h.power = power;
  probePass(w, h, since, () => undefined);
  h.sup.last = last;
}

export function drain(w: World, name: string, reason: string, at: number): void {
  Object.assign(host(w, name).slurm!, { drain: true, reason, reasonAt: at });
}

export function maintenance(
  w: World,
  name: string,
  reason: string,
  by: string,
  since: number
): void {
  host(w, name).sup.maintenance = { since, by, reason };
  pushEvent(w, supervisionEvent(name, 'MaintenanceStart', reason, by, since));
}

export const JOB_MS = 4000;

/** A job that ended well before the run; `detail` is what its pack writes of a host. */
export function doneJob(
  w: World,
  pack: ActionJob['pack'],
  action: string,
  hosts: string[],
  detail: (host: string) => string,
  by: string,
  started: number,
  reason = ''
): SimAction {
  const results = Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: detail(h) }]));
  return {
    id: uuidFromSix(w.rand),
    pack,
    action,
    hosts,
    by,
    reason,
    state: 'success',
    started,
    ended: started + JOB_MS,
    done: hosts.length,
    results,
  };
}

/** A rule of Prometheus that fires at the start, whatever the hosts do. */
export const staticAlert = (
  a: Pick<SimAlert, 'name' | 'severity' | 'host' | 'summary'> & Partial<SimAlert>,
  now: number
): SimAlert => ({ since: now, state: 'firing', derived: false, ...a });

/** Dates the alerts that follow these hosts: each fired `held` ms after the time of its host. */
export function dateAlerts(
  w: World,
  times: ReadonlyMap<string, number>,
  held: (a: SimAlert) => number
): void {
  for (const a of w.alerts) {
    const time = a.derived && a.host !== null ? times.get(a.host) : undefined;
    if (time !== undefined) a.since = time + held(a);
  }
}
