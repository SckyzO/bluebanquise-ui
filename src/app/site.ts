// What this site has: the two contexts that a live site fills when it starts. The demo has it all,
// and gives neither.
import { createContext } from 'react';
import { OPTIONAL_TOOLS, type OptionalTool } from './mode';

/** What a page needs before it can show anything on a live site. */
export type SitePart =
  | 'alertmanager'
  | 'prometheus'
  | 'supervision'
  | 'operation'
  | 'slurm'
  | 'loki'
  | 'slurmrestd'
  | 'settings';

/** The parts that BBUI has no code for yet on a live site. */
export const MissingContext = createContext<readonly SitePart[]>([]);

/** The optional tools that the site has set up. */
export const ToolsContext = createContext<ReadonlySet<OptionalTool>>(new Set(OPTIONAL_TOOLS));
