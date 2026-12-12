import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { App } from './App';
import { routes } from './routes';

const renderAt = (path: string) =>
  render(
    <DataSourceProvider source={createSimulatorSource()}>
      <App
        router={createMemoryRouter(routes, { initialEntries: [path] })}
        loaded={{ config: DEFAULT_CONFIG, warning: null }}
      />
    </DataSourceProvider>
  );

describe('App', () => {
  it('renders the product name', () => {
    renderAt('/');
    expect(screen.getByText('BlueBanquise')).toBeInTheDocument();
  });

  it('opens a host page for an operator', () => {
    renderAt('/hosts/c017');
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
  });

  it('locks the Slurm page once the role drops to viewer', () => {
    renderAt('/slurm');
    expect(screen.getByRole('heading', { level: 1, name: 'Slurm' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(screen.getByText('Slurm pages need the operator level')).toBeInTheDocument();
  });

  it('drops the Loki tool from the sidebar for a viewer, as the Logs page is locked', () => {
    renderAt('/');
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
    expect(sidebar().getByRole('button', { name: 'Loki · Explore' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(sidebar().queryByRole('button', { name: 'Loki · Explore' })).toBeNull();
    for (const tool of ['Grafana', 'Alertmanager', 'Prometheus']) {
      expect(sidebar().getByRole('button', { name: tool })).toBeInTheDocument();
    }
  });
});
