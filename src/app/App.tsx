import { LinkProvider, type LinkComponentProps } from '@sckyzo/cosmos-react';
import { Link, RouterProvider } from 'react-router';
import type { LoadedConfig } from '../config';
import { ConfigOverridesProvider } from './ConfigOverridesProvider';
import { PreferencesProvider } from './PreferencesProvider';
import { RoleProvider } from './RoleProvider';

// Hands on every prop (`ref`, `className`, `onClick`, `aria-*`), as the Cosmos routing guide asks.
const AppLink = ({ href, ...props }: LinkComponentProps) => <Link to={href} {...props} />;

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
            <RouterProvider router={router} />
          </LinkProvider>
        </PreferencesProvider>
      </RoleProvider>
    </ConfigOverridesProvider>
  );
}
