// Which packs a site has.
import type { SourceTile } from './model';

/**
 * False for a pack whose summary is a 404. True while it has not answered: its tile then has no age
 * either, but not that failure. A pack that has an age is there, whatever a list of it says.
 */
export const isInstalled = (tile: SourceTile): boolean =>
  tile.asOf !== 0 || tile.failure?.kind !== 'absent';
