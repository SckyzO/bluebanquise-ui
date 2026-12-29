import { useConfig } from '../config';
import { sizeClass, type SizeClass } from './clusterSize';
import type { Snapshot } from './model';
import { useSnapshot } from './source';

const selectSize = (s: Snapshot) => s.inventory.length;

/** The size of this cluster, from the hosts of its inventory and the numbers of the site. */
export const useSizeClass = (): SizeClass => sizeClass(useSnapshot(selectSize), useConfig().maps);
