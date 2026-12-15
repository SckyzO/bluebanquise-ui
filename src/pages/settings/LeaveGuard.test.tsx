import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { Outlet, RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigOverridesProvider } from '../../app/ConfigOverridesProvider';
import { CustomizerContext } from '../../app/customizerContext';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { useRole } from '../../app/role';
import { RoleProvider } from '../../app/RoleProvider';
import { DEFAULT_CONFIG } from '../../config';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { Settings } from '../Settings';

// The real role provider, so the guard and the switch meet as they do in the Shell.
function RoleButtons() {
  const { role, setRole } = useRole();
  const { pathname, search } = useLocation();
  return (
    <>
      <p data-testid="role">{role}</p>
      <p data-testid="where">{pathname + search}</p>
      {(['viewer', 'operator', 'admin'] as const).map((r) => (
        <button key={r} type="button" onClick={() => setRole(r)}>
          become {r}
        </button>
      ))}
    </>
  );
}

function Harness() {
  const source = useState(() => createSimulatorSource())[0];
  const router = useState(() =>
    createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <>
              <RoleButtons />
              <button type="button" onClick={() => void router.navigate('/alerts')}>
                go to alerts
              </button>
              <Outlet />
            </>
          ),
          children: [
            { path: 'settings', element: <Settings /> },
            { path: '*', element: null },
          ],
        },
      ],
      { initialEntries: ['/settings?tab=configuration'] }
    )
  )[0];
  return (
    <RoleProvider>
      <CustomizerContext value={{ openCustomizer: () => {} }}>
        <PreferencesProvider>
          <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
            <DataSourceProvider source={source}>
              <RouterProvider router={router} useTransitions={false} />
            </DataSourceProvider>
          </ConfigOverridesProvider>
        </PreferencesProvider>
      </CustomizerContext>
    </RoleProvider>
  );
}

const asked = () => screen.queryByRole('alertdialog', { name: 'Discard unsaved changes?' });
const role = () => screen.getByTestId('role').textContent;
const become = (r: string) => fireEvent.click(screen.getByRole('button', { name: `become ${r}` }));
const field = () => screen.getByRole('textbox', { name: 'Cluster name' });

function showAsAdmin() {
  localStorage.clear();
  render(<Harness />);
  become('admin');
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

describe('switching the role with unsaved configuration changes', () => {
  it('asks first; Keep editing keeps the admin role and the draft', () => {
    showAsAdmin();
    fireEvent.change(field(), { target: { value: 'orion' } });
    become('operator');
    expect(asked()).toBeInTheDocument();
    expect(role()).toBe('admin');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Keep editing' }));
    expect(asked()).toBeNull();
    expect(role()).toBe('admin');
    expect(field()).toHaveValue('orion');
  });

  it('Discard drops the draft and switches to operator', () => {
    showAsAdmin();
    fireEvent.change(field(), { target: { value: 'orion' } });
    become('operator');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(asked()).toBeNull();
    expect(role()).toBe('operator');
    become('admin');
    expect(field()).not.toHaveValue('orion');
  });

  it('a clean draft switches at once', () => {
    showAsAdmin();
    become('operator');
    expect(asked()).toBeNull();
    expect(role()).toBe('operator');
  });

  it('picking the role already held asks nothing', () => {
    showAsAdmin();
    fireEvent.change(field(), { target: { value: 'orion' } });
    become('admin');
    expect(asked()).toBeNull();
    expect(role()).toBe('admin');
  });

  it('leaving for another page still asks, as before', () => {
    showAsAdmin();
    fireEvent.change(field(), { target: { value: 'orion' } });
    fireEvent.click(screen.getByRole('button', { name: 'go to alerts' }));
    expect(asked()).toBeInTheDocument();
    expect(screen.getByTestId('where').textContent).toBe('/settings?tab=configuration');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(screen.getByTestId('where').textContent).toBe('/alerts');
    expect(role()).toBe('admin');
  });
});
