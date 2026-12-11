import { applyAppearance } from '@sckyzo/cosmos-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { App } from './app/App';
import { loadAppearance } from './app/appearance';
import { routes } from './app/routes';
import { loadConfig } from './config';
import { DataSourceProvider } from './data/source';
import './index.css';
import { createSimulatorSource } from './sim';

// Before the first render, so the page never flashes the default theme.
applyAppearance(loadAppearance());

const loaded = await loadConfig();
const source = createSimulatorSource();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DataSourceProvider source={source}>
      <App router={createBrowserRouter(routes)} loaded={loaded} />
    </DataSourceProvider>
  </StrictMode>
);
