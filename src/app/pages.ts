import {
  ClipboardList,
  Cpu,
  LayoutDashboard,
  ScrollText,
  Server,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

/** The pages of the Monitoring section, in the sidebar and in the command palette. */
export const PAGES: { label: string; to: string; icon: LucideIcon; operatorOnly: boolean }[] = [
  { label: 'Overview', to: '/', icon: LayoutDashboard, operatorOnly: false },
  { label: 'Operations', to: '/operations', icon: ClipboardList, operatorOnly: false },
  { label: 'Hosts', to: '/hosts', icon: Server, operatorOnly: false },
  { label: 'Slurm', to: '/slurm', icon: Cpu, operatorOnly: true },
  { label: 'Alerts', to: '/alerts', icon: TriangleAlert, operatorOnly: false },
  { label: 'Logs', to: '/logs', icon: ScrollText, operatorOnly: true },
];

/** Whether the page at `to` opens for an operator only. */
export const operatorOnly = (to: string) => PAGES.find((p) => p.to === to)?.operatorOnly === true;
