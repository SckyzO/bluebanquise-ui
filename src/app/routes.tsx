import type { Params, RouteObject } from 'react-router';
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

// The Topbar title of a route.
export type RouteHandle = { title: (params: Params) => string };

const titled = (title: string): RouteHandle => ({ title: () => title });

export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      {
        index: true,
        element: (
          <Needs part="supervision" heading="Overview">
            <Overview />
          </Needs>
        ),
        handle: titled('Overview'),
      },
      {
        path: 'operations',
        element: (
          <Needs part="supervision" heading="Operations">
            <Operations />
          </Needs>
        ),
        handle: titled('Operations'),
      },
      {
        path: 'hosts',
        element: (
          <Needs part="supervision" heading="Hosts">
            <Hosts />
          </Needs>
        ),
        handle: titled('Hosts'),
      },
      {
        path: 'alerts',
        element: (
          <Needs part="alertmanager" heading="Alerts">
            <Alerts />
          </Needs>
        ),
        handle: titled('Alerts'),
      },
      {
        path: 'slurm',
        element: (
          <RequireOperator what="Slurm pages">
            <Needs part="slurm" heading="Slurm">
              <Slurm />
            </Needs>
          </RequireOperator>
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
        element: (
          <OnSite to="/settings">
            <Settings />
          </OnSite>
        ),
        handle: titled('Settings'),
      },
      { path: '*', element: <NotFound />, handle: titled('Not found') },
    ],
  },
];
