// Slurm: the state of each node.
import { slurmPackState } from '../../data/rules';
import type { PackState, SlurmHosts, SummaryV1 } from '../../data/wire';
import { partitionsOf } from '../inventory';
import { slurmState } from '../slurm';
import type { SlurmNode, World } from '../world';
import { counts, seconds, summary } from './common';

// The state as sinfo writes it: a drained node with jobs left is still draining.
function sinfoState(node: SlurmNode): string {
  const state = slurmState(node);
  if (state === 'drain') return node.jobs.length > 0 ? 'draining' : 'drained';
  return { down: 'down*', idle: 'idle', alloc: 'allocated', mix: 'mixed' }[state];
}

// lib/common.py node_state: the reason shows only when the node is out of production.
function nodeText(node: SlurmNode, packState: PackState): string {
  let text = sinfoState(node);
  if (node.down) text += ' (not responding)';
  if (packState !== 'ok' && node.reason !== '') text += `: ${node.reason}`;
  return text;
}

// sinfo %H: the local time of the Slurm server, `YYYY-MM-DDTHH:MM:SS`; Slurm gives none with no reason.
function sinfoTime(ms: number | null): string {
  if (ms === null) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** `GET /webui/slurm/api/hosts`: every node as `node_answer` gives it, sorted by name. */
export function slurmHosts(w: World): SlurmHosts {
  const c = counts();
  const cpus = { allocated: 0, idle: 0, other: 0, total: 0 };
  const hosts = w.hosts
    .filter((h) => h.slurm !== null)
    .map((h) => {
      const node = h.slurm!;
      const state = slurmPackState(slurmState(node), false)!;
      c[state]++;
      cpus.allocated += node.alloc;
      cpus.total += node.cpus;
      return {
        host: h.inv.name,
        group: h.inv.group,
        slurm_state: sinfoState(node),
        reason: node.reason,
        reason_time: sinfoTime(node.reasonAt),
        partitions: partitionsOf(h.inv.name, h.group),
        state,
        text: nodeText(node, state),
        drained: slurmState(node) === 'drain' && node.jobs.length === 0,
        as_of: seconds(w.packs.slurm.asOf),
      };
    })
    .sort((a, b) => (a.host < b.host ? -1 : 1));
  cpus.idle = cpus.total - cpus.allocated;
  return {
    hosts,
    counts: c,
    cpus,
    jobs: { running: w.running.size, pending: w.pending.length },
    as_of: seconds(w.packs.slurm.asOf),
    error: null,
    refresh: w.packs.slurm.refresh,
  };
}

export function slurmSummary(w: World, now: number): SummaryV1 {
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
    const text = nodeText(h.slurm, packState);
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
