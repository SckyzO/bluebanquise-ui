import {
  ClipboardList,
  Cpu,
  LayoutDashboard,
  ScrollText,
  Server,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useContext } from 'react';
import { hasSlurm } from '../data/packs';
import { useSnapshot } from '../data/source';
import type { OptionalTool } from './mode';
import { useRole } from './role';
import { ToolsContext } from './site';

type Page = {
  label: string;
  to: string;
  icon: LucideIcon;
  operatorOnly: boolean;
  /** The optional tool the page is made of: a site without it does not have the page. */
  tool?: OptionalTool;
};

/** The pages of the Monitoring section, in the sidebar and in the command palette. */
export const PAGES: Page[] = [
  { label: 'Overview', to: '/', icon: LayoutDashboard, operatorOnly: false },
  { label: 'Operations', to: '/operations', icon: ClipboardList, operatorOnly: false },
  { label: 'Hosts', to: '/hosts', icon: Server, operatorOnly: false },
  { label: 'Slurm', to: '/slurm', icon: Cpu, operatorOnly: true },
  { label: 'Alerts', to: '/alerts', icon: TriangleAlert, operatorOnly: false },
  { label: 'Logs', to: '/logs', icon: ScrollText, operatorOnly: true, tool: 'loki' },
];

/** `absent`: this site does not have the page. `locked`: it does, and the role does not open it. */
export type PageAccess = 'open' | 'locked' | 'absent';

/**
 * Which pages open here, for whoever is logged in. Everything that leads to a page asks it: the
 * sidebar, the palette, the shortcuts and their help, the saved filters and the routes.
 */
export function usePageAccess(): (to: string) => PageAccess {
  const tools = useContext(ToolsContext);
  const { role, canRead } = useRole();
  // A boolean, so that who asks is not drawn again at every snapshot.
  const slurm = useSnapshot(hasSlurm);
  return (to) => {
    if (to === '/settings') return role === 'admin' ? 'open' : 'locked';
    const page = PAGES.find((p) => p.to === to);
    if (page?.tool !== undefined && !tools.has(page.tool)) return 'absent';
    if (to === '/slurm' && !slurm) return 'absent';
    return page?.operatorOnly === true && !canRead ? 'locked' : 'open';
  };
}
