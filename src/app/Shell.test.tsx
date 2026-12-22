import { render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../config';
import { DataSourceProvider } from '../data/source';
import { createLiveSource } from '../live';
import { createSimulatorSource } from '../sim';
import { App } from './App';
import { DirectorProvider } from './directorContext';
import { routes } from './routes';

afterEach(() => localStorage.clear());

const router = (path: string) => createMemoryRouter(routes, { initialEntries: [path] });

describe('the Shell and the store', () => {
  it('reports the first-seen times to the simulated store', () => {
    const source = createSimulatorSource();
    const report = vi.spyOn(source.store, 'reportFirstSeen');
    render(
      <DataSourceProvider source={source}>
        <DirectorProvider director={source.director}>
          <App router={router('/profile')} loaded={{ config: DEFAULT_CONFIG, warning: null }} />
        </DirectorProvider>
      </DataSourceProvider>
    );
    expect(report).toHaveBeenCalled();
  });

  it('writes nothing on its own without a Director', () => {
    // The live store throws at any write: an effect that did would take the page down.
    render(
      <DataSourceProvider source={createLiveSource()}>
        <DirectorProvider director={null}>
          <App router={router('/profile')} loaded={{ config: DEFAULT_CONFIG, warning: null }} />
        </DirectorProvider>
      </DataSourceProvider>
    );
    expect(document.querySelector('h1')).toHaveTextContent('Profile');
  });
});
