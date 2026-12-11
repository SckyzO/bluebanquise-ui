// Slurm: the state of each node.
import type { SlurmState } from '../../data/model';
import { slurmPackState } from '../../data/rules';
import type { SummaryV1 } from '../../data/wire';
import type { SlurmNode, World } from '../world';
import { counts, seconds, summary } from './common';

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
