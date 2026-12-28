// What this site has: the context that a live site fills when it starts. The demo has it all, and
// does not give it.
import { createContext, useContext } from 'react';
import { OPTIONAL_TOOLS, type OptionalTool } from './mode';

/** The optional tools that the site has set up. */
export const ToolsContext = createContext<ReadonlySet<OptionalTool>>(new Set(OPTIONAL_TOOLS));

/** Whether the site has set up an optional tool, whose data the pages then show. */
export const useHasTool = (tool: OptionalTool): boolean => useContext(ToolsContext).has(tool);
