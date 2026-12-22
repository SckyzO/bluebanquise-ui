import { applyAppearance } from '@sckyzo/cosmos-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { App } from './app/App';
import { loadAppearance } from './app/appearance';
import { readBasePath, routerBasename } from './app/basePath';
import { routes } from './app/routes';
import { loadConfig } from './config';
import { DirectorProvider } from './app/directorContext';
import { DataSourceProvider } from './data/source';
import './index.css';
import { createSimulatorSource } from './sim';

// Before the first render, so the page never flashes the default theme.
applyAppearance(loadAppearance());

const basePath = readBasePath(document);
// The world is made while the browser fetches config.json, not after it.
const loading = loadConfig(basePath);
const source = createSimulatorSource();
const loaded = await loading;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DataSourceProvider source={source}>
      <DirectorProvider director={source.director}>
        <App
          router={createBrowserRouter(routes, { basename: routerBasename(basePath) })}
          loaded={loaded}
        />
      </DirectorProvider>
    </DataSourceProvider>
  </StrictMode>
);
