import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import type { Root } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { loadConfig, type Config } from '../config';
import { DataSourceProvider } from '../data/source';
import { App } from './App';
import { routerBasename } from './basePath';
import { blockageText, type Blockage } from './blockage';
import { DirectorProvider } from './directorContext';
import { LoggedOut } from './LoggedOut';
import { LoggingOut } from './LoggingOut';
import { LogOutContext } from './logOutContext';
import type { Mode } from './mode';
import { PortraitsContext } from './portraits';
import { loadPreferences } from './preferences';
import { routes } from './routes';
import { LOGIN_REFUSED, LoginRefused, type Me } from './session';
import { ToolsContext } from './site';
import type { Started } from './started';
import { StartScreen } from './StartScreen';
import { timeZoneOf } from './time';

/**
 * Loads and starts one mode. `config` gives the configuration the page will have: a starter that
 * reads it calls it once nothing can fail any more. `onFailure` is called at each try that fails
 * before it has started, with the block when too many logins have failed.
 */
export type Starter = (
  config: () => Promise<Config>,
  onFailure: (blocked?: Blockage) => void
) => Promise<Started>;

/** Draws the app in `root` once the mode's module has started, and says so when it cannot. */
export async function start(
  root: Root,
  basePath: string,
  mode: Mode,
  starters: Record<Mode, Starter>
): Promise<void> {
  let failed = false;
  // Together: the demo's world is made while the browser fetches config.json, not after it.
  let loading = loadConfig(basePath, mode);
  // What kept the login from answering most likely kept config.json from it too: ask again.
  const loaded = () => {
    if (failed) loading = loadConfig(basePath, mode);
    failed = false;
    return loading;
  };
  const config = async () => (await loaded()).config;
  let started: Started;
  try {
    started = await starters[mode](config, (blocked) => {
      failed = true;
      // The providers of the page are not there yet.
      const zone = () => timeZoneOf(loadPreferences().times);
      const text = blocked
        ? blockageText(blocked, zone())
        : { hint: 'Trying again every 5 seconds.' };
      root.render(<StartScreen {...text} />);
    });
  } catch (error) {
    if (error instanceof LoginRefused) {
      root.render(<StartScreen {...LOGIN_REFUSED} />);
      return;
    }
    // Most often a file of the app that an update has replaced since the page was opened.
    console.error(error);
    root.render(<StartScreen hint="Reload the page to try again." />);
    return;
  }
  const page = await loaded();
  const router = createBrowserRouter(routes, { basename: routerBasename(basePath) });
  const { session, gate: Gate, logOut: forget } = started;
  const appFor = (account: Me | null, logOut: (() => Promise<void>) | null) => (
    <DataSourceProvider source={started.source}>
      <DirectorProvider director={started.director}>
        <ToolsContext value={started.tools}>
          <PortraitsContext value={started.portraits}>
            <LogOutContext value={logOut}>
              <App router={router} loaded={page} session={session} account={account} />
            </LogOutContext>
          </PortraitsContext>
        </ToolsContext>
      </DirectorProvider>
    </DataSourceProvider>
  );
  if (Gate !== null) {
    root.render(
      <StrictMode>
        <Gate>{appFor}</Gate>
      </StrictMode>
    );
    return;
  }
  let leaving = false;
  const logOut =
    forget &&
    (async () => {
      if (leaving) return;
      leaving = true;
      draw();
      const { confirmed, saved } = await forget();
      // At once: the app would say that its login is refused.
      flushSync(() =>
        root.render(
          <LoggedOut confirmed={confirmed} saved={saved} onLeave={() => window.location.reload()} />
        )
      );
      // Its timers and those of the source stop.
      session?.refuse();
    });
  // Made once: drawing the line of Log out leaves the app as it is.
  const app = appFor(null, logOut);
  const draw = () =>
    root.render(
      <StrictMode>
        {app}
        {logOut && <LoggingOut isUnderWay={leaving} />}
      </StrictMode>
    );
  draw();
}
