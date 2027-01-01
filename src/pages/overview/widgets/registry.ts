// The widgets of the Overview: what each one needs, and its card. Their ids and their places are in
// src/components/widgetLines.ts.
import type { ComponentType } from 'react';
import type { WidgetId } from '../../../components/widgetLines';
import { HappenedCard } from '../HappenedCard';
import { LoadCard } from '../LoadCard';
import type { WidgetSite } from './useWidgetSite';

export interface Widget {
  /** Whether this site and this reader have it. Without it, its room goes to the others. */
  isOffered: (site: WidgetSite) => boolean;
  /** `isBeside`: another widget shares its row. Each is as tall as its row. */
  Body: ComponentType<{ isBeside: boolean }>;
}

export const WIDGETS: Record<WidgetId, Widget> = {
  load: { isOffered: () => true, Body: LoadCard },
  happened: {
    // Its texts are not for a viewer, and a site with neither Loki nor a pack that lists its jobs
    // has nothing to put in it.
    isOffered: (site) => site.canRead && (site.hasLoki || site.hasOperation || site.hasSlurm),
    Body: HappenedCard,
  },
};
