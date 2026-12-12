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

  it('opens the Hosts page from the sidebar, for a viewer too', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Hosts' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Hosts' })).toBeInTheDocument();
  });

  it('locks the Slurm page once the role drops to viewer', () => {
    renderAt('/slurm');
    expect(screen.getByRole('heading', { level: 1, name: 'Slurm' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(screen.getByText('Slurm pages need the operator level')).toBeInTheDocument();
  });

  it('orders the topbar: search, simulated cluster, customize, notifications, profile', () => {
    renderAt('/');
    const controls = [
      screen.getByRole('button', { name: /Search pages and hosts/ }),
      screen.getByText('Simulated cluster'),
      screen.getByRole('button', { name: 'Customize' }),
      screen.getByRole('button', { name: /^Notifications/ }),
      screen.getByRole('button', { name: /jdoe/ }),
    ];
    for (const [before, after] of controls.slice(0, -1).map((c, i) => [c, controls[i + 1]!])) {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('drops the Loki tool from the sidebar for a viewer, as the Logs page is locked', () => {
    renderAt('/');
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
    expect(sidebar().getByRole('button', { name: 'Loki' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(sidebar().queryByRole('button', { name: 'Loki' })).toBeNull();
    for (const tool of ['Grafana', 'Alertmanager', 'Prometheus', 'Thanos']) {
      expect(sidebar().getByRole('button', { name: tool })).toBeInTheDocument();
    }
  });
});
