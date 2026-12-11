// Operation: the power state of each host.
import { powerPackState } from '../../data/rules';
import type { SummaryV1 } from '../../data/wire';
import type { World } from '../world';
import { counts, seconds, summary } from './common';

// lib/common.py host_power: a host off is ok, a BMC that does not answer is an error.
export function operationSummary(w: World, now: number): SummaryV1 {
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
