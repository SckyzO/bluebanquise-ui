import type { DataSource } from '../../data/source';
import { useAskedOnce } from './useAskedOnce';

const ask = (source: DataSource) => source.queryProbeScripts();

/** The probe scripts that the site has installed, as `useAskedOnce` reads them. */
export function useProbeScripts(enabled: boolean) {
  const { data: scripts, ...rest } = useAskedOnce(enabled, ask);
  return { scripts, ...rest };
}
