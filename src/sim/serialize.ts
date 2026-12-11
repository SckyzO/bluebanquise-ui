// The world in the formats of the real APIs, as each pack and tool would answer now. Texts,
// states and times follow the pack code (bluebanquise/user_interface, collections/management/
// roles/bluebanquise_<pack>/files): the summaries go through the same normalizers as real ones.
import type { ActionJob, SlurmState } from '../data/model';
import { powerPackState, slurmPackState } from '../data/rules';
import type {
  LokiQueryResponse,
  PackJob,
  PackJobs,
  PackState,
  SlurmrestdJobs,
  SummaryV1,
  SupervisionEvents,
  SupervisionHosts,
  WireBundle,
} from '../data/wire';
import { fold } from '../data/nodeset';
import type { SimHost, SlurmNode, World } from './world';

const seconds = (ms: number) => Math.floor(ms / 1000);

type Counts = Record<PackState, number>;
const counts = (): Counts => ({ ok: 0, error: 0, maintenance: 0, unknown: 0 });

// The packs give the cluster the first state of this list that one of its hosts has.
function clusterState(c: Counts): PackState {
  return (['error', 'unknown', 'ok', 'maintenance'] as const).find((s) => c[s] > 0) ?? 'unknown';
}

function summary(
  w: World,
  pack: 'supervision' | 'operation' | 'slurm',
  hosts: SummaryV1['hosts'],
  c: Counts,
  text: string,
  now: number
): SummaryV1 {
  // as_of is the oldest data of all hosts.
  let asOf = seconds(now);
  for (const h of Object.values(hosts)) asOf = Math.min(asOf, h.as_of);
  return {
    contract: 1,
    pack,
    version: w.packs[pack].version,
    as_of: asOf,
    refresh: w.packs[pack].refresh,
    cluster: { state: clusterState(c), text },
    hosts,
  };
}

// ─── Supervision ─────────────────────────────────────────────────────────────────

// lib/common.py host_summary: maintenance wins, then an error (failed or latched), then never
// probed.
function supervisionState(h: SimHost): PackState {
  if (h.sup.maintenance !== null) return 'maintenance';
  if (h.sup.latched || Object.keys(h.sup.failed).length > 0) return 'error';
  return h.sup.probed ? 'ok' : 'unknown';
}

function supervisionHosts(w: World): SupervisionHosts {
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
function supervisionSummary(w: World, list: SupervisionHosts, now: number): SummaryV1 {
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

// ─── Operation ───────────────────────────────────────────────────────────────────

// lib/common.py host_power: a host off is ok, a BMC that does not answer is an error.
function operationSummary(w: World, now: number): SummaryV1 {
  const hosts: SummaryV1['hosts'] = {};
  const c = counts();
  const powered = { on: 0, off: 0 };
  for (const h of w.hosts) {
    const { state, detail } = h.power;
    const packState = powerPackState(state, false);
    c[packState]++;
    if (state === 'on' || state === 'off') powered[state]++;
    const text =
      state === 'bmc'
        ? `BMC error: ${detail}`
        : state === 'unknown'
          ? 'power state not read yet'
          : state;
    const name = h.inv.name;
    hosts[name] = {
      state: packState,
      text,
      url: `hosts/${name}`,
      as_of: seconds(w.packs.operation.asOf),
    };
  }
  const texts = [
    powered.on > 0 && `${powered.on} on`,
    powered.off > 0 && `${powered.off} off`,
    c.error > 0 && `${c.error} BMC error`,
    c.unknown > 0 && `${c.unknown} unknown`,
  ].filter((t) => t !== false);
  return summary(w, 'operation', hosts, c, texts.join(', ') || 'no host with a BMC', now);
}

// ─── Slurm ───────────────────────────────────────────────────────────────────────

function slurmState(node: SlurmNode): SlurmState {
  if (node.down) return 'down';
  if (node.drain) return 'drain';
  if (node.alloc === 0) return 'idle';
  return node.alloc >= node.cpus ? 'alloc' : 'mix';
}

// The state as sinfo writes it: a drained node with jobs left is still draining.
function sinfoState(node: SlurmNode): string {
  const state = slurmState(node);
  if (state === 'drain') return node.jobs.length > 0 ? 'draining' : 'drained';
  return { down: 'down*', idle: 'idle', alloc: 'allocated', mix: 'mixed' }[state];
}

// lib/common.py node_state: the reason shows only when the node is out of production.
function slurmSummary(w: World, now: number): SummaryV1 {
  const hosts: SummaryV1['hosts'] = {};
  const c = counts();
  let alloc = 0;
  let total = 0;
  for (const h of w.hosts) {
    if (h.slurm === null) continue;
    const packState = slurmPackState(slurmState(h.slurm), false)!;
    c[packState]++;
    alloc += h.slurm.alloc;
    total += h.slurm.cpus;
    let text = sinfoState(h.slurm);
    if (h.slurm.down) text += ' (not responding)';
    if (packState !== 'ok' && h.slurm.reason !== '') text += `: ${h.slurm.reason}`;
    const name = h.inv.name;
    hosts[name] = {
      state: packState,
      text,
      url: `hosts/${name}`,
      as_of: seconds(w.packs.slurm.asOf),
    };
  }
  const texts = (
    [
      ['ok', 'ok'],
      ['maintenance', 'drained'],
      ['error', 'down'],
      ['unknown', 'unknown'],
    ] as const
  )
    .filter(([s]) => c[s] > 0)
    .map(([s, label]) => `${c[s]} ${label}`);
  texts.push(`${alloc}/${total} CPUs allocated`);
  texts.push(`${w.running.size} running, ${w.pending.length} pending jobs`);
  return summary(w, 'slurm', hosts, c, texts.join(', '), now);
}

// ─── slurmrestd ──────────────────────────────────────────────────────────────────

const noVal = (n: number) => ({ set: true, infinite: false, number: n });

function slurmrestdJobs(w: World): SlurmrestdJobs {
  const running = [...w.running.values()].map((j) => ({
    job_id: j.id,
    name: j.name,
    user_name: j.user,
    account: j.account,
    partition: j.partition,
    nodes: fold(j.nodes),
    cpus: noVal(j.cpus),
    job_state: ['RUNNING'],
    start_time: noVal(seconds(j.start)),
    submit_time: noVal(seconds(j.submit)),
    state_reason: 'None',
  }));
  const pending = w.pending.map((j) => ({
    job_id: j.id,
    name: j.name,
    user_name: j.user,
    account: j.account,
    partition: j.partition,
    nodes: '',
    cpus: noVal(j.cpus),
    job_state: ['PENDING'],
    start_time: noVal(0),
    submit_time: noVal(seconds(j.submit)),
    state_reason: j.reason,
  }));
  return { jobs: [...running, ...pending] };
}

// ─── Events, jobs and the journal ────────────────────────────────────────────────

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
function supervisionEvents(w: World): Record<string, SupervisionEvents> {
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

function jobMessage(j: ActionJob): string {
  const hosts = fold(j.hosts);
  if (j.state === 'running') return `${j.done}/${j.hosts.length} hosts done`;
  const failed = j.hosts.filter((h) => j.results[h]?.ok === false);
  return failed.length === 0 ? `${hosts}: done` : `${hosts}: failed on ${fold(failed)}`;
}

function packJobs(w: World): PackJobs {
  const jobs: PackJobs = { supervision: [], operation: [], slurm: [] };
  for (const j of w.actions) {
    const job: PackJob = {
      job: j.id,
      action: j.action,
      // A Supervision job is the probe of one host in the pack: that shape when it is one.
      ...(j.pack === 'supervision' && j.hosts.length === 1
        ? { host: j.hosts[0] }
        : { hosts: fold(j.hosts) }),
      by: j.by,
      state: j.state,
      message: jobMessage(j),
      started: seconds(j.started),
      ended: j.ended === null ? null : seconds(j.ended),
      ...(j.reason !== '' && { reason: j.reason }),
      results: Object.fromEntries(Object.entries(j.results).map(([h, r]) => [h, { ...r }])),
    };
    jobs[j.pack].push(job);
  }
  return jobs;
}

// One stream per pack API, as the journal of its unit.
function audit(w: World): LokiQueryResponse {
  const result: LokiQueryResponse['data']['result'] = [];
  for (const pack of ['supervision', 'operation', 'slurm'] as const) {
    const values = w.journal
      .filter((l) => l.pack === pack)
      .map((l): [string, string] => [`${Math.floor(l.ts)}000000`, l.line]);
    if (values.length > 0) result.push({ stream: { unit: `bluebanquise-${pack}-api` }, values });
  }
  return { status: 'success', data: { resultType: 'streams', result } };
}

// ─── Everything ──────────────────────────────────────────────────────────────────

/** What every source would answer at `now`. */
export function serialize(w: World, now: number): WireBundle {
  const supervisionList = supervisionHosts(w);
  return {
    summaries: [
      supervisionSummary(w, supervisionList, now),
      operationSummary(w, now),
      slurmSummary(w, now),
    ],
    supervisionHosts: supervisionList,
    // No alert, silence or log line is simulated yet: the tools answer with empty lists.
    alerts: [],
    silences: [],
    pending: { status: 'success', data: { alerts: [] } },
    logs: { status: 'success', data: { resultType: 'streams', result: [] } },
    jobs: slurmrestdJobs(w),
    audit: audit(w),
    supervisionEvents: supervisionEvents(w),
    packJobs: packJobs(w),
  };
}
