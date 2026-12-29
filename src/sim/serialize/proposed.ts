// The probe on a Prometheus query and "not checked" are proposals to the Supervision pack (9 and 10
// of lab/reference/README.md). The world always has both: with `proposed` false, the serializers
// answer as a site whose pack has neither, which never ran that probe.
import { isOnQuery } from '../checks';
import type { SimHost } from '../world';

const others = <T>(byProbe: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(byProbe).filter(([id]) => !isOnQuery(id)));

/** The host itself, or a copy without its probes on a query. Only these can be not checked. */
export function hostSeen(h: SimHost, proposed: boolean): SimHost {
  if (proposed || !h.checks.probes.some(({ id }) => isOnQuery(id))) return h;
  return {
    ...h,
    checks: { ...h.checks, probes: h.checks.probes.filter(({ id }) => !isOnQuery(id)) },
    sup: { ...h.sup, failed: others(h.sup.failed), notChecked: {}, lastChecked: {} },
  };
}

const FAILED = /^(failed: )(.+)$/i;

/**
 * The text of an error or of a probe's job, "Failed: a, b", without the probes on a query. One that
 * names no other stays whole: the host was put in error, and may be drained, for that probe.
 */
export function failureSeen(text: string, proposed: boolean): string {
  const [, start, names] = FAILED.exec(text) ?? [];
  if (proposed || names === undefined) return text;
  const left = names.split(', ').filter((id) => !isOnQuery(id));
  return left.length === 0 ? text : start + left.join(', ');
}
