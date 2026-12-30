// Supervision: the host list, its summary and the events of each host.
import type {
  SummaryV1,
  SupervisionEvents,
  SupervisionGroups,
  SupervisionHostConfig,
  SupervisionHostDetail,
  SupervisionHosts,
  SupervisionProbes,
} from '../../data/wire';
import { ON_QUERY, PACK_SCRIPTS } from '../../data/checks';
import { supervisionState } from '../supervision';
import { host, type World } from '../world';
import { seconds, summary, counts } from './common';
import { failureSeen, hostSeen } from './proposed';

/** GET /webui/supervision/api/hosts; `proposed` as `hostSeen` says, here and below. */
export function supervisionHosts(w: World, proposed: boolean): SupervisionHosts {
  const c = counts();
  const hosts = w.hosts.map((all) => {
    const h = hostSeen(all, proposed);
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
      ...(proposed && { not_checked: Object.keys(h.sup.notChecked) }),
    };
  });
  return { hosts, counts: c };
}

// bluebanquise-supervision-api contract_host: a host in maintenance or never probed is read now. The
// pack has no "not checked" yet: that text is of a proposal.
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
            : s.last_probe === null
              ? 'never probed'
              : `${s.not_checked?.length ?? 0} not checked`;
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
export function supervisionHost(w: World, name: string, proposed: boolean): SupervisionHostDetail {
  const h = hostSeen(host(w, name), proposed);
  const iso = (t: number) => new Date(t).toISOString();
  const state = supervisionState(h);
  const result = (probe: string, args: string) => {
    const failed = h.sup.failed[probe];
    const notChecked = h.sup.notChecked[probe];
    const last = h.sup.lastChecked[probe];
    return {
      args,
      exit_code: failed !== undefined ? 1 : notChecked !== undefined ? 3 : 0,
      error: failed !== undefined,
      duration: 0,
      stdout: '',
      stderr: failed ?? notChecked ?? '',
      ...(notChecked !== undefined && {
        last_checked: last === undefined ? null : { time: iso(last.at), error: last.error },
      }),
    };
  };
  // The SSH gate and the drift check have a field of their own.
  const checks = h.checks.probes.filter(({ id }) => id !== 'ssh' && id !== 'drift');
  const drift = h.checks.probes.find(({ id }) => id === 'drift');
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
      ...(proposed && { not_checked: Object.keys(h.sup.notChecked) }),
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
          ssh: h.checks.probes.some(({ id }) => id === 'ssh') ? !('ssh' in h.sup.failed) : null,
          failed: Object.keys(h.sup.failed),
          probes: Object.fromEntries(checks.map(({ id, args }) => [id, result(id, args)])),
          ...(drift && {
            drift: {
              error: driftOutput !== undefined,
              duration: 0,
              // Behind a failed gate nothing is compared, and the pack says why in stderr.
              ...('ssh' in h.sup.failed
                ? { findings: [], stderr: driftOutput ?? '' }
                : { findings: driftOutput === undefined ? [] : [driftOutput], stderr: '' }),
            },
          }),
        }
      : null,
  };
}

// The hosts a group gives checks to: every host of the world is supervised.
const members = (w: World, group: string) =>
  w.hosts.filter((h) => h.checks.merged.groups.includes(group));

// GET /webui/supervision/api/hosts/<host>/config: the merged configuration of the host, each
// setting with its group. The answer is a copy: the world keeps its own.
export function supervisionConfig(w: World, name: string): SupervisionHostConfig {
  const { groups, ...merged } = host(w, name).checks.merged;
  return {
    host: name,
    groups: groups.map((g) => ({ name: g, hosts: members(w, g).length })),
    ...structuredClone(merged),
  };
}

// GET /webui/supervision/api/groups: the block of each group, before any merge.
export function supervisionGroups(w: World): SupervisionGroups {
  return {
    groups: [...w.site.checks].map(([name, block]) => ({
      name,
      hosts: members(w, name).map((h) => h.inv.name),
      probes: { ...block.probes },
      drift_check: block.drift_check ?? null,
      actions: { ...block.actions },
      ssh_username: block.ssh?.username ?? null,
    })),
  };
}

// GET /webui/supervision/api/probes: what the folder of the probes holds, by name. The probe on a
// query is proposed with the route.
export function supervisionProbes(): SupervisionProbes {
  const pack = PACK_SCRIPTS.map(({ name, onHost, usage }) => ({ name, onHost, usage }));
  const others = [
    { name: ON_QUERY, onHost: false, usage: "'<query>' above|below <threshold>" },
    { name: 'ssh_gather', onHost: true, usage: null },
  ];
  return {
    test: false,
    probes: [...pack, ...others]
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, onHost, usage }) => ({
        name,
        runs_on: onHost ? 'host' : 'management',
        usage: usage === null ? null : `${name} ${usage}`,
      })),
  };
}

const WIRE_KINDS: readonly string[] = [
  'Error',
  'Action',
  'Acknowledge',
  'MaintenanceStart',
  'MaintenanceEnd',
];

// events.yml of each host, oldest first. The pack numbers a host's events from 1: the simulator
// gives the number of the world, which only grows, so a number never moves when the cap drops
// the oldest events.
export function supervisionEvents(w: World, proposed: boolean): Record<string, SupervisionEvents> {
  const byHost: Record<string, SupervisionEvents> = {};
  for (const e of [...w.events].reverse()) {
    if (e.src !== 'supervision' || e.host === null || !WIRE_KINDS.includes(e.kind)) continue;
    (byHost[e.host] ??= { events: [] }).events.push({
      number: e.id,
      kind: e.kind as SupervisionEvents['events'][number]['kind'],
      time: new Date(e.ts).toISOString(),
      // The probe daemon's own events have no author.
      ...(e.user !== 'supervision' && { by: e.user }),
      message: e.kind === 'Error' ? failureSeen(e.text, proposed) : e.text,
    });
  }
  return byHost;
}
