import type { Host } from '../data/model';
import type { PackState } from '../data/wire';

const WORST_FIRST: Record<PackState, number> = { error: 0, unknown: 1, maintenance: 2, ok: 3 };

/** The hosts that are not OK, the worst first, then by name: at most `limit` of them. */
export function watchList(hosts: Host[], limit = 6): Host[] {
  return hosts
    .filter((h) => h.fed !== 'ok')
    .sort((a, b) => WORST_FIRST[a.fed] - WORST_FIRST[b.fed] || a.name.localeCompare(b.name))
    .slice(0, limit);
}
