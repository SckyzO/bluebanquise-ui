import { LinkProvider } from '@sckyzo/cosmos-react';
import { RouterProvider } from 'react-router';
import type { LoadedConfig } from '../config';
import { AppLink } from './AppLink';
import { ConfigOverridesProvider } from './ConfigOverridesProvider';
import { PreferencesProvider } from './PreferencesProvider';
import { RoleProvider } from './RoleProvider';
import { TimeRangeProvider } from './TimeRangeProvider';

// The router applies its state at once (`useTransitions={false}`): in a transition the commit comes
// late, and `setSearchParams(fn)` would hand `fn` the params of the last commit, losing a change made
// just before. The app has no lazy routes or loaders that a transition would help.
export function App({
  router,
  loaded,
}: {
  router: Parameters<typeof RouterProvider>[0]['router'];
  loaded: LoadedConfig;
}) {
  return (
    <ConfigOverridesProvider loaded={loaded}>
      <RoleProvider>
        <PreferencesProvider>
          <LinkProvider component={AppLink}>
            <TimeRangeProvider>
              <RouterProvider router={router} useTransitions={false} />
            </TimeRangeProvider>
          </LinkProvider>
        </PreferencesProvider>
      </RoleProvider>
    </ConfigOverridesProvider>
  );
}
