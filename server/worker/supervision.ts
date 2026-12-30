// What Supervision says of one host: who holds it in maintenance, and whether its checks pass.
import { fromSupervisionEvents, fromSupervisionHost } from '../../src/data/normalize/supervision';
import type { SupervisionEvents, SupervisionHostDetail } from '../../src/data/wire';
import { passes, type PassFacts, type PlanNode } from '../../src/store/plans';
import type { PackClient } from './packs';
import { silentOf, type Silent } from './silent';

/** The last pass of a host, on the clock of the pack, ms. `job`: the one that asked for it, if any. */
export type Pass = { job: string | null; startedAt: number; endedAt: number };

export const hostPath = (host: string) => `api/hosts/${encodeURIComponent(host)}`;

/** The detail of a host, null when Supervision does not have it, or why it does not say. */
export async function readHost(
  packs: Pick<PackClient, 'get'>,
  host: string
): Promise<SupervisionHostDetail | null | Silent> {
  const answer = await packs.get<SupervisionHostDetail | null>('supervision', hostPath(host));
  if ('silent' in answer) return silentOf('supervision', answer.silent);
  if (answer.status === 404) return null;
  const { status, body } = answer;
  const isDetail = status === 200 && typeof body?.maintenance?.active === 'boolean';
  return isDetail ? body : silentOf('supervision');
}

/** The maintenance of a host that Supervision has, null for none. */
export const maintenanceOf = ({
  maintenance: { active, by, reason },
}: SupervisionHostDetail): PlanNode['maintenance'] =>
  active ? { by: by ?? '', reason: reason ?? '' } : null;

/** The last pass in the detail of a host, null for none. */
export const passOf = ({ probes }: SupervisionHostDetail): Pass | null =>
  probes
    ? {
        job: probes.request_id,
        startedAt: Date.parse(probes.started),
        endedAt: Date.parse(probes.finished),
      }
    : null;

/** What else tells whether a pass lets the host come back. */
type Circumstances = Pick<PassFacts, 'now'> & {
  /** Why Slurm holds it out, empty when it does not; null when Slurm did not say. */
  slurmReason: string | null;
  /** When the plan drained it, null when it did not. */
  drainedAt: number | null;
};

/**
 * Whether the last pass in the detail of a host lets it come back. Its events are read when only they
 * can tell.
 */
export async function readPasses(
  packs: Pick<PackClient, 'get'>,
  host: string,
  detail: SupervisionHostDetail,
  { slurmReason, now, drainedAt }: Circumstances
): Promise<boolean | Silent> {
  const isWhole = detail.probes === null || typeof detail.probes?.probes === 'object';
  if (typeof detail.summary?.latched !== 'boolean' || !isWhole) return silentOf('supervision');
  const { probes, latched, maintenance } = fromSupervisionHost(detail, null);
  const notChecked = probes.filter((one) => one.notChecked);
  // What stopped the node may be the probe that could not check.
  if (slurmReason === null && notChecked.length > 0) return false;
  const facts = {
    failed: probes.filter(({ ok }) => ok === false).length,
    passed: probes.filter(({ ok }) => ok === true).length,
    notChecked,
    latched,
    slurmReason: slurmReason ?? '',
    outSince: [maintenance?.since ?? null, drainedAt],
    now,
  };
  const said = passes({ ...facts, events: null });
  if (said !== null) return said;

  const answer = await packs.get<SupervisionEvents | null>(
    'supervision',
    `${hostPath(host)}/events`
  );
  if ('silent' in answer) return silentOf('supervision', answer.silent);
  if (answer.status === 404) return false;
  if (answer.status !== 200 || !Array.isArray(answer.body?.events)) return silentOf('supervision');
  const events = fromSupervisionEvents({ [host]: answer.body });
  return passes({ ...facts, events }) === true;
}
