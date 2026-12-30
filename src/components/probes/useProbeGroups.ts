import type { DataSource } from '../../data/source';
import { useAskedOnce } from './useAskedOnce';

const ask = (source: DataSource) => source.queryProbeGroups();

/** The probe configuration of each inventory group, as `useAskedOnce` reads it. */
export function useProbeGroups(enabled: boolean) {
  const { data, ...rest } = useAskedOnce(enabled, ask);
  return { groups: data, ...rest };
}
