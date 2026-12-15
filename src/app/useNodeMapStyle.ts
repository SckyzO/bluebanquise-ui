import { useMemo } from 'react';
import type { NodeMapStyle } from '../components/nodeMapStyle';
import { useConfig } from '../config';
import { usePreferences } from './preferencesContext';

/** The style the maps and the partitions draw: the user's own, else the site's. */
export function useNodeMapStyle(): {
  site: NodeMapStyle;
  personal: NodeMapStyle | null;
  style: NodeMapStyle;
} {
  const site = useConfig().nodeMapStyle;
  const personal = usePreferences().preferences.nodeMapStyle;
  return useMemo(() => ({ site, personal, style: personal ?? site }), [site, personal]);
}
