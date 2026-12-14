import { LinkProvider, type LinkComponentProps } from '@sckyzo/cosmos-react';
import { Link, RouterProvider } from 'react-router';
import type { LoadedConfig } from '../config';
import { ConfigOverridesProvider } from './ConfigOverridesProvider';
import { PreferencesProvider } from './PreferencesProvider';
import { RoleProvider } from './RoleProvider';

// Hands on every prop (`ref`, `className`, `onClick`, `aria-*`), as the Cosmos routing guide asks.
const AppLink = ({ href, ...props }: LinkComponentProps) => <Link to={href} {...props} />;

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
            <RouterProvider router={router} useTransitions={false} />
          </LinkProvider>
        </PreferencesProvider>
      </RoleProvider>
    </ConfigOverridesProvider>
  );
}
