import type { Params, RouteObject } from 'react-router';
import { Alerts } from '../pages/Alerts';
import { Host } from '../pages/Host';
import { HostOldPage } from '../pages/host-old/HostOldPage';
import { Hosts } from '../pages/Hosts';
import { Logs } from '../pages/Logs';
import { NotFound } from '../pages/NotFound';
import { Operations } from '../pages/Operations';
import { Overview } from '../pages/Overview';
import { Settings } from '../pages/Settings';
import { Slurm } from '../pages/Slurm';
import { RequireOperator } from './RoleProvider';
import { Shell } from './Shell';

// The Topbar title of a route.
export type RouteHandle = { title: (params: Params) => string };

const titled = (title: string): RouteHandle => ({ title: () => title });

export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { index: true, element: <Overview />, handle: titled('Overview') },
      { path: 'operations', element: <Operations />, handle: titled('Operations') },
      { path: 'hosts', element: <Hosts />, handle: titled('Hosts') },
      { path: 'alerts', element: <Alerts />, handle: titled('Alerts') },
      {
        path: 'slurm',
        element: (
          <RequireOperator what="Slurm pages">
            <Slurm />
          </RequireOperator>
        ),
        handle: titled('Slurm'),
      },
      {
        path: 'logs',
        element: (
          <RequireOperator what="Logs">
            <Logs />
          </RequireOperator>
        ),
        handle: titled('Logs'),
      },
      {
        path: 'hosts/:name',
        element: (
          <RequireOperator what="Host pages">
            <Host />
          </RequireOperator>
        ),
        handle: { title: (params) => params.name ?? 'Host' } satisfies RouteHandle,
      },
      {
        path: 'hosts_oldpage/:name',
        element: (
          <RequireOperator what="Host pages">
            <HostOldPage />
          </RequireOperator>
        ),
        handle: {
          title: (params) => `${params.name ?? 'Host'} (old page)`,
        } satisfies RouteHandle,
      },
      { path: 'settings', element: <Settings />, handle: titled('Settings') },
      { path: '*', element: <NotFound />, handle: titled('Not found') },
    ],
  },
];
