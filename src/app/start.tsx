import { StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { loadConfig, type Config } from '../config';
import { DataSourceProvider } from '../data/source';
import { App } from './App';
import { routerBasename } from './basePath';
import { DirectorProvider } from './directorContext';
import type { Mode } from './mode';
import { routes } from './routes';
import { LOGIN_REFUSED, LoginRefused } from './session';
import { MissingContext, ToolsContext } from './site';
import type { Started } from './started';
import { StartScreen } from './StartScreen';

/**
 * Loads and starts one mode. `config` gives the configuration the page will have: a starter that
 * reads it calls it once nothing can fail any more. `onFailure` is called at each try that fails
 * before it has started, with what the page says instead of "BBUI does not answer" when it did.
 */
export type Starter = (
  config: () => Promise<Config>,
  onFailure: (blocked?: string) => void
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
      root.render(<StartScreen title={blocked} hint="Trying again every 5 seconds." />);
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
  root.render(
    <StrictMode>
      <DataSourceProvider source={started.source}>
        <DirectorProvider director={started.director}>
          <MissingContext value={started.missing}>
            <ToolsContext value={started.tools}>
              <App
                router={createBrowserRouter(routes, { basename: routerBasename(basePath) })}
                loaded={page}
                session={started.session}
              />
            </ToolsContext>
          </MissingContext>
        </DirectorProvider>
      </DataSourceProvider>
    </StrictMode>
  );
}
