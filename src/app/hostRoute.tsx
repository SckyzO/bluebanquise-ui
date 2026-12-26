import type { RouteObject } from 'react-router';
import { Host } from '../pages/Host';
import { SectionPage } from '../pages/host/SectionPage';
import { sectionTitle } from '../pages/host/sections';
import { RequireOperator } from './RoleProvider';
import type { RouteHandle } from './routes';

const handle: RouteHandle = {
  title: (params, can) => sectionTitle(params.name ?? '', params['*'], can.store),
};

/**
 * The host page: `Host` is the layout, which holds the run, the dialogs and the pause across the
 * sections, and its child draws the section. The Overview is the index; `*` takes the other
 * sub-pages, and `Host` sends an unknown one to the Overview.
 */
export const hostRoute: RouteObject = {
  path: 'hosts/:name',
  element: (
    <RequireOperator what="Host pages">
      <Host />
    </RequireOperator>
  ),
  children: [
    { index: true, element: <SectionPage />, handle },
    { path: '*', element: <SectionPage />, handle },
  ],
};
