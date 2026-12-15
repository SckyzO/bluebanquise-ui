import { LAYER_STATES, type Layer, type StateKey } from '../../../components/mapLayers';

export type SampleGroup = { group: string; states: StateKey[] };

// The nodes of each group: the states of the layer in turn, so every one shows at least once. A
// fixed list, no random draw and no clock: the preview shows the same nodes every time.
const SIZES: readonly (readonly [string, number])[] = [
  ['fn_compute', 14],
  ['fn_gpu', 8],
  ['fn_login', 6],
];

function sampleOf(layer: Layer): SampleGroup[] {
  const ids = LAYER_STATES[layer].map((s) => s.id);
  // A host that is not a Slurm node is a login node: `none` stays in fn_login.
  const inGroups = ids.filter((id) => id !== 'none' || layer !== 'slurm');
  return SIZES.map(([group, size]) => {
    // `none` first, so a short login group still holds it.
    const own =
      group === 'fn_login'
        ? [...ids.filter((id) => !inGroups.includes(id)), ...inGroups]
        : inGroups;
    return { group, states: Array.from({ length: size }, (_, i) => own[i % own.length]) };
  });
}

export const PREVIEW_SAMPLE: Record<Layer, SampleGroup[]> = {
  fed: sampleOf('fed'),
  sup: sampleOf('sup'),
  power: sampleOf('power'),
  slurm: sampleOf('slurm'),
  alerts: sampleOf('alerts'),
};

/** Two sample partitions, with their Slurm node counts (the states a partition counts). */
export const PREVIEW_PARTITIONS: { name: string; counts: Record<string, number> }[] = [
  { name: 'compute', counts: { idle: 5, mix: 3, alloc: 4, down: 1 } },
  { name: 'gpu', counts: { idle: 1, alloc: 3, drain: 2, unknown: 1 } },
];

/** Three sample Hosts rows: the federated, supervision and Slurm state of a host. */
export const PREVIEW_HOSTS: { name: string; fed: StateKey; sup: StateKey; slurm: StateKey }[] = [
  { name: 'c001', fed: 'ok', sup: 'ok', slurm: 'mix' },
  { name: 'c002', fed: 'error', sup: 'error', slurm: 'down' },
  { name: 'c003', fed: 'maintenance', sup: 'maintenance', slurm: 'drain' },
];
