// What this site has: the two contexts that a live site fills when it starts. The demo has it all,
// and gives neither.
import { createContext, useContext } from 'react';
import { OPTIONAL_TOOLS, type OptionalTool } from './mode';

/** What a page needs before it can show anything on a live site. */
export type SitePart = 'loki' | 'slurmrestd';

/** The parts that BBUI has no code for yet on a live site. */
export const MissingContext = createContext<readonly SitePart[]>([]);

/** The optional tools that the site has set up. */
export const ToolsContext = createContext<ReadonlySet<OptionalTool>>(new Set(OPTIONAL_TOOLS));

/**
 * Whether BBUI reads a part of the site: `missing` while it has no code for it, `unset` on a site
 * that has not set the tool up, whatever BBUI can read.
 */
export type PartState = 'read' | 'missing' | 'unset';

export function usePartState(part: SitePart): PartState {
  const missing = useContext(MissingContext);
  const tools = useContext(ToolsContext);
  if (!tools.has(part)) return 'unset';
  return missing.includes(part) ? 'missing' : 'read';
}
