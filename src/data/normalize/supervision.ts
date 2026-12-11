// Supervision events of a host.
import type { ClusterEvent, HostDetail, InventoryHost } from '../model';
import type { SupervisionEvents, SupervisionHostDetail } from '../wire';

export const byNewest = (a: { ts: number }, b: { ts: number }) => b.ts - a.ts;

/**
 * The events of every host, newest first. The id is the host and the number of the event, unique
 * in Supervision. A user event has `by`; the probe daemon's Error and Action events have none.
 */
export function fromSupervisionEvents(byHost: Record<string, SupervisionEvents>): ClusterEvent[] {
  const list: ClusterEvent[] = [];
  for (const [host, { events }] of Object.entries(byHost)) {
    for (const e of events) {
      list.push({
        id: `supervision/${host}/${e.number}`,
        ts: Date.parse(e.time),
        host,
        src: 'supervision',
        kind: e.kind,
        text: e.message,
        user: e.by ?? 'supervision',
      });
    }
  }
  return list.sort(byNewest);
}

/**
 * The Supervision part of a host page, from `GET /webui/supervision/api/hosts/<host>`. `probes` are
 * the probes of the host's group, which fix the order and the arguments; the pack answers the last
 * pass of each (the drift check apart, which has a field of its own). A probe the last pass did not
 * run has not answered: its result is unknown.
 */
export function fromSupervisionHost(
  detail: SupervisionHostDetail,
  probes: InventoryHost['probes']
): HostDetail['supervision'] {
  const pass = detail.probes;
  const { maintenance } = detail;
  return {
    lastProbe: detail.summary.last_probe === null ? null : Date.parse(detail.summary.last_probe),
    probes: probes.map(([name, args]) => {
      if (pass === null) return { name, args, ok: null, output: '' };
      const found =
        name === 'drift'
          ? pass.drift && {
              error: pass.drift.error,
              output: [...pass.drift.findings, pass.drift.stderr].filter(Boolean).join('\n'),
            }
          : pass.probes[name] && {
              error: pass.probes[name].error,
              output: pass.probes[name].stderr || pass.probes[name].stdout,
            };
      return found
        ? { name, args, ok: !found.error, output: found.error ? found.output : '' }
        : { name, args, ok: null, output: '' };
    }),
    maintenance: maintenance.active
      ? {
          since: Date.parse(maintenance.since ?? ''),
          by: maintenance.by ?? '',
          reason: maintenance.reason ?? '',
        }
      : null,
  };
}
