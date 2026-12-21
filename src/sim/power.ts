// Whether a host has power, and whether it runs: what a reader of the world asks before it lets a
// host answer for itself. Its imports are types only, so any module of the simulator can use it,
// the ones world.ts imports included, without an import cycle.
import type { SimHost, World } from './world';

/**
 * The host has power and is not powered off: it runs, or boots. A host whose BMC does not answer
 * may still run, as c330 does; one that lost its power (`power.lost`) does not.
 */
export const powered = (h: SimHost): boolean => h.power.state !== 'off' && h.power.lost !== true;

/** The host runs: it is powered and has booted, so its daemons can answer (a slurmd may fail). */
export const hostRuns = (w: World, h: SimHost): boolean => powered(h) && w.now >= h.upAt;
