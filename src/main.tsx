import { applyAppearance } from '@sckyzo/cosmos-react';
import { createRoot } from 'react-dom/client';
import { loadAppearance } from './app/appearance';
import { readBasePath } from './app/basePath';
import { readDemoLogin, readMode } from './app/mode';
import { start } from './app/start';
import './index.css';

// Before the first render, so the page never flashes the default theme.
applyAppearance(loadAppearance());

const basePath = readBasePath(document);

// Each mode is a module of its own, loaded on demand: a live site never asks for the simulator.
void start(createRoot(document.getElementById('root')!), basePath, readMode(document), {
  demo: () => import('./app/startDemo').then((m) => m.startDemo(readDemoLogin(document))),
  live: (config, onFailure) =>
    import('./app/startLive').then((m) => m.startLive(basePath, config, onFailure)),
});
