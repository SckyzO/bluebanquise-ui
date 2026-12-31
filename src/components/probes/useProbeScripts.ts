import type { DataSource } from '../../data/source';
import { useAskedOnce } from './useAskedOnce';

const ask = (source: DataSource) => source.queryProbeScripts();

/**
 * The probe scripts that the site has installed, as `useAskedOnce` reads them. `test`: Supervision can
 * run one alone, false until it says so.
 */
export function useProbeScripts(enabled: boolean) {
  const { data, ...rest } = useAskedOnce(enabled, ask);
  return { scripts: data?.scripts ?? null, test: data?.test ?? false, ...rest };
}
