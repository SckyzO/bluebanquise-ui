import { createSimulatorSource } from '../sim';
import { OPTIONAL_TOOLS } from './mode';
import type { Started } from './started';

/** The demo: the simulator and its Director. Only main.tsx loads it, and never on a live site. */
export function startDemo(): Started {
  const source = createSimulatorSource();
  return {
    source,
    director: source.director,
    session: null,
    logOut: null,
    missing: [],
    tools: new Set(OPTIONAL_TOOLS),
  };
}
