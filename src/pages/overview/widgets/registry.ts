// The widgets of the Overview: what each one needs, its card, and its row in the
// drawer of "Add widget". Their ids and their places are in src/components/widgetLines.ts.
import type { ComponentType } from 'react';
import type { WidgetId } from '../../../components/widgetLines';
import { HappenedCard } from '../HappenedCard';
import { AllocatedCard, LoadCard, PowerCard } from '../LoadCard';
import {
  AllocatedDrawing,
  HappenedDrawing,
  LoadDrawing,
  MyNodesAndRacksDrawing,
  MyNodesDrawing,
  PlansDrawing,
  PowerDrawing,
  QueueDrawing,
  RacksDrawing,
  StorageDrawing,
} from './drawings';
import { MyNodesAndRacksCard, MyNodesCard, RacksCard } from './nodesAndRacks';
import { PlansCard } from './PlansCard';
import { QueueCard } from './QueueCard';
import { StorageCard } from './StorageCard';
import type { WidgetSite } from './useWidgetSite';

export interface Widget {
  /** Whether this site and this reader have it. Without it, its room goes to the others. */
  isOffered: (site: WidgetSite) => boolean;
  /** `isBeside`: another widget shares its row. Each is as tall as its row. */
  Body: ComponentType<{ isBeside: boolean }>;
  /** What it shows, in a few words. */
  words: string;
  Drawing: ComponentType;
}

export const WIDGETS: Record<WidgetId, Widget> = {
  allocated: {
    isOffered: (site) => site.hasSlurm,
    Body: AllocatedCard,
    words: 'CPU and GPU, in %',
    Drawing: AllocatedDrawing,
  },
  power: {
    isOffered: () => true,
    Body: PowerCard,
    words: 'The cluster, in kW',
    Drawing: PowerDrawing,
  },
  load: {
    isOffered: () => true,
    Body: LoadCard,
    words: 'The two in one',
    Drawing: LoadDrawing,
  },
  happened: {
    // Its texts are not for a viewer, and a site with neither Loki nor a pack that lists its jobs
    // has nothing to put in it.
    isOffered: (site) => site.canRead && (site.hasLoki || site.hasOperation || site.hasSlurm),
    Body: HappenedCard,
    words: 'The last 24 hours',
    Drawing: HappenedDrawing,
  },
  queue: {
    isOffered: (site) => site.hasSlurm,
    Body: QueueCard,
    words: 'Why jobs wait',
    Drawing: QueueDrawing,
  },
  plans: {
    isOffered: (site) => site.hasPlans,
    Body: PlansCard,
    words: 'The next 7 days',
    Drawing: PlansDrawing,
  },
  mine: {
    // A viewer takes no node.
    isOffered: (site) => site.canRead,
    Body: MyNodesCard,
    words: 'Assigned to me',
    Drawing: MyNodesDrawing,
  },
  racks: {
    isOffered: (site) => site.hasRacks,
    Body: RacksCard,
    words: 'The worst first',
    Drawing: RacksDrawing,
  },
  'mine-racks': {
    isOffered: (site) => site.canRead && site.hasRacks,
    Body: MyNodesAndRacksCard,
    words: 'The two in one, shorter',
    Drawing: MyNodesAndRacksDrawing,
  },
  storage: {
    // Without its expression, it says which setting to write.
    isOffered: () => true,
    Body: StorageCard,
    words: 'Space used',
    Drawing: StorageDrawing,
  },
};

/** The id of a part of the page, for the drawer, which scrolls to what it has changed. */
export const placeOf = (part: WidgetId | 'map'): string => `overview-${part}`;
