import { LinkProvider } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { RouterProvider } from 'react-router';
import { ConfigContext, type LoadedConfig } from '../config';
import { AppLink } from './AppLink';
import { ConfigOverridesProvider } from './ConfigOverridesProvider';
import { PreferencesProvider } from './PreferencesProvider';
import { RoleProvider } from './RoleProvider';
import type { Me, Session } from './session';
import { TimeRangeProvider } from './TimeRangeProvider';

// The router applies its state at once (`useTransitions={false}`): in a transition the commit comes
// late, and `setSearchParams(fn)` would hand `fn` the params of the last commit, losing a change made
// just before. The app has no lazy routes or loaders that a transition would help.
export function App({
  router,
  loaded,
  session = null,
  account = null,
}: {
  router: Parameters<typeof RouterProvider>[0]['router'];
  loaded: LoadedConfig;
  /** Who is logged in on a live site; null in the demo. */
  session?: Session | null;
  /** Who logged in to the demo; null when it opens without its login page. */
  account?: Me | null;
}) {
  return (
    <SiteConfig loaded={loaded} live={session !== null}>
      <RoleProvider session={session} account={account}>
        <PreferencesProvider>
          <LinkProvider component={AppLink}>
            <TimeRangeProvider>
              <RouterProvider router={router} useTransitions={false} />
            </TimeRangeProvider>
          </LinkProvider>
        </PreferencesProvider>
      </RoleProvider>
    </SiteConfig>
  );
}

// A live site shows its deployed values: the overrides are the demo's, saved in this browser, and a
// demo opened on the same address may have left some.
function SiteConfig({
  loaded,
  live,
  children,
}: {
  loaded: LoadedConfig;
  live: boolean;
  children: ReactNode;
}) {
  if (live) return <ConfigContext value={loaded}>{children}</ConfigContext>;
  return <ConfigOverridesProvider loaded={loaded}>{children}</ConfigOverridesProvider>;
}
