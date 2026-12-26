import type { Params, RouteObject } from 'react-router';
import type { Can } from '../data/source';
import { Alerts } from '../pages/Alerts';
import { Hosts } from '../pages/Hosts';
import { Logs } from '../pages/Logs';
import { NotFound } from '../pages/NotFound';
import { Operations } from '../pages/Operations';
import { Overview } from '../pages/Overview';
import { Profile } from '../pages/Profile';
import { Settings } from '../pages/Settings';
import { Slurm } from '../pages/Slurm';
import { hostRoute } from './hostRoute';
import { Needs } from './notConnected';
import { OnSite } from './OnSite';
import { RequireOperator } from './RoleProvider';
import { Shell } from './Shell';

// The Topbar title of a route, on a source that can do `can`.
export type RouteHandle = { title: (params: Params, can: Can) => string };

const titled = (title: string): RouteHandle => ({ title: () => title });

export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      {
        index: true,
        element: <Overview />,
        handle: titled('Overview'),
      },
      {
        path: 'operations',
        element: (
          <Needs part="hostDetails" heading="Operations">
            <Operations />
          </Needs>
        ),
        handle: titled('Operations'),
      },
      {
        path: 'hosts',
        element: <Hosts />,
        handle: titled('Hosts'),
      },
      {
        path: 'alerts',
        element: <Alerts />,
        handle: titled('Alerts'),
      },
      {
        path: 'slurm',
        element: (
          <OnSite to="/slurm">
            <RequireOperator what="Slurm pages">
              <Slurm />
            </RequireOperator>
          </OnSite>
        ),
        handle: titled('Slurm'),
      },
      {
        path: 'logs',
        element: (
          <OnSite to="/logs">
            <RequireOperator what="Logs">
              <Needs part="loki" heading="Logs">
                <Logs />
              </Needs>
            </RequireOperator>
          </OnSite>
        ),
        handle: titled('Logs'),
      },
      hostRoute,
      { path: 'profile', element: <Profile />, handle: titled('Profile') },
      {
        path: 'settings',
        element: <Settings />,
        handle: titled('Settings'),
      },
      { path: '*', element: <NotFound />, handle: titled('Not found') },
    ],
  },
];
