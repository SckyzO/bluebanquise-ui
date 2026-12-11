// Supervision: the host list, its summary and the events of each host.
import type {
  SummaryV1,
  SupervisionEvents,
  SupervisionHostDetail,
  SupervisionHosts,
} from '../../data/wire';
import { supervisionState } from '../supervision';
import { host, type SimHost, type World } from '../world';
import { seconds, summary, counts } from './common';

export function supervisionHosts(w: World): SupervisionHosts {
  const c = counts();
  const hosts = w.hosts.map((h) => {
    const state = supervisionState(h);
    c[state]++;
    return {
      host: h.inv.name,
      group: h.inv.group,
      state,
      latched: h.sup.latched,
      maintenance: h.sup.maintenance !== null,
      last_probe: h.sup.probed ? new Date(h.sup.last).toISOString() : null,
      failed: Object.keys(h.sup.failed),
    };
  });
  return { hosts, counts: c };
}

// bluebanquise-supervision-api contract_host: a host in maintenance or never probed is read now.
export function supervisionSummary(w: World, list: SupervisionHosts, now: number): SummaryV1 {
  const hosts: SummaryV1['hosts'] = {};
  for (const s of list.hosts) {
    const text =
      s.state === 'ok'
        ? 'ok'
        : s.state === 'error'
          ? s.failed.length > 0
            ? `failed: ${s.failed.join(', ')}`
            : 'error not acknowledged'
          : s.state === 'maintenance'
            ? 'maintenance'
            : 'never probed';
    const asOf =
      s.state === 'maintenance' || s.last_probe === null ? now : Date.parse(s.last_probe);
    hosts[s.host] = { state: s.state, text, url: `hosts/${s.host}`, as_of: seconds(asOf) };
  }
  const text = (['ok', 'error', 'maintenance', 'unknown'] as const)
    .filter((s) => list.counts[s] > 0)
    .map((s) => `${list.counts[s]} ${s}`)
    .join(', ');
  return summary(w, 'supervision', hosts, list.counts, text || 'no supervised host', now);
}

// GET /webui/supervision/api/hosts/<host>: the summary of the host, its maintenance and the probes
// of its last pass. The drift check has a field of its own. The simulator times no probe.
export function supervisionHost(w: World, name: string): SupervisionHostDetail {
  const h: SimHost = host(w, name);
  const iso = (t: number) => new Date(t).toISOString();
  const state = supervisionState(h);
  const result = (probe: string, args: string) => {
    const output = h.sup.failed[probe];
    return {
      args,
      exit_code: output === undefined ? 0 : 1,
      error: output !== undefined,
      duration: 0,
      stdout: '',
      stderr: output ?? '',
    };
  };
  const checks = h.inv.probes.filter(([probe]) => probe !== 'drift');
  const drift = h.inv.probes.find(([probe]) => probe === 'drift');
  const driftOutput = h.sup.failed.drift;
  return {
    summary: {
      host: name,
      group: h.inv.group,
      state,
      latched: h.sup.latched,
      maintenance: h.sup.maintenance !== null,
      last_probe: h.sup.probed ? iso(h.sup.last) : null,
      failed: Object.keys(h.sup.failed),
    },
    maintenance: {
      active: h.sup.maintenance !== null,
      since: h.sup.maintenance && iso(h.sup.maintenance.since),
      by: h.sup.maintenance && h.sup.maintenance.by,
      reason: h.sup.maintenance && h.sup.maintenance.reason,
    },
    probes: h.sup.probed
      ? {
          host: name,
          started: iso(h.sup.last),
          finished: iso(h.sup.last),
          request_id: null,
          ssh: h.inv.probes.some(([probe]) => probe.startsWith('ssh'))
            ? !('ssh' in h.sup.failed)
            : null,
          failed: Object.keys(h.sup.failed),
          probes: Object.fromEntries(checks.map(([probe, args]) => [probe, result(probe, args)])),
          ...(drift && {
            drift: {
              error: driftOutput !== undefined,
              duration: 0,
              findings: driftOutput === undefined ? [] : [driftOutput],
              stderr: '',
            },
          }),
        }
      : null,
  };
}

const WIRE_KINDS: readonly string[] = [
  'Error',
  'Action',
  'Acknowledge',
  'MaintenanceStart',
  'MaintenanceEnd',
  'Note',
];

// events.yml of each host, oldest first. The pack numbers a host's events from 1: the simulator
// gives the number of the world, which only grows, so a number never moves when the cap drops
// the oldest events.
export function supervisionEvents(w: World): Record<string, SupervisionEvents> {
  const byHost: Record<string, SupervisionEvents> = {};
  for (const e of [...w.events].reverse()) {
    if (e.src !== 'supervision' || e.host === null || !WIRE_KINDS.includes(e.kind)) continue;
    (byHost[e.host] ??= { events: [] }).events.push({
      number: e.id,
      kind: e.kind as SupervisionEvents['events'][number]['kind'],
      time: new Date(e.ts).toISOString(),
      // The probe daemon's own events have no author.
      ...(e.user !== 'supervision' && { by: e.user }),
      message: e.text,
    });
  }
  return byHost;
}
