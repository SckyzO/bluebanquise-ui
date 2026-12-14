import { LinkProvider, type LinkComponentProps } from '@sckyzo/cosmos-react';
import { Link, RouterProvider } from 'react-router';
import { ConfigContext, type LoadedConfig } from '../config';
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
    <ConfigContext value={loaded}>
      <RoleProvider>
        <PreferencesProvider>
          <LinkProvider component={AppLink}>
            <RouterProvider router={router} />
          </LinkProvider>
        </PreferencesProvider>
      </RoleProvider>
    </ConfigContext>
  );
}
