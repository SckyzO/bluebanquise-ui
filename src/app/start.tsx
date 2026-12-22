import { StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { loadConfig } from '../config';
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

/** Loads and starts one mode; `onFailure` is called at each try that fails before it has started. */
export type Starter = (onFailure: () => void) => Promise<Started>;

/** Draws the app in `root` once the mode's module has started, and says so when it cannot. */
export async function start(
  root: Root,
  basePath: string,
  mode: Mode,
  starters: Record<Mode, Starter>
): Promise<void> {
  let failed = false;
  // Together: the demo's world is made while the browser fetches config.json, not after it.
  const loading = loadConfig(basePath, mode);
  let started: Started;
  try {
    started = await starters[mode](() => {
      failed = true;
      root.render(<StartScreen hint="Trying again every 5 seconds." />);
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
  // What kept the login from answering most likely kept config.json from it too: ask again.
  const loaded = await (failed ? loadConfig(basePath, mode) : loading);
  root.render(
    <StrictMode>
      <DataSourceProvider source={started.source}>
        <DirectorProvider director={started.director}>
          <MissingContext value={started.missing}>
            <ToolsContext value={started.tools}>
              <App
                router={createBrowserRouter(routes, { basename: routerBasename(basePath) })}
                loaded={loaded}
                session={started.session}
              />
            </ToolsContext>
          </MissingContext>
        </DirectorProvider>
      </DataSourceProvider>
    </StrictMode>
  );
}
