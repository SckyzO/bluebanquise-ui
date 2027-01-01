import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { Outlet, RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigOverridesProvider } from '../../app/ConfigOverridesProvider';
import { CustomizerContext } from '../../app/customizerContext';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { useRole, useRoleSwitchGuard } from '../../app/role';
import { RoleProvider } from '../../app/RoleProvider';
import { DEFAULT_CONFIG } from '../../config';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { defineTabs } from '../tabParam';
import { PROFILE_TABS } from '../profile/profileTabs';
import { Settings } from '../Settings';
import { LeaveGuard } from './LeaveGuard';

// The real role provider, so the guard and the switch meet as they do in the Shell.
function RoleButtons() {
  const { role, setRole } = useRole();
  const { pathname, search } = useLocation();
  return (
    <>
      <p data-testid="role">{role}</p>
      <p data-testid="where">{pathname + search}</p>
      {(['viewer', 'operator', 'admin'] as const).map((r) => (
        <button key={r} type="button" onClick={() => setRole!(r)}>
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
              <button type="button" onClick={() => void router.navigate('/settings?tab=general')}>
                open settings
              </button>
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
      // Settings is opened once the role is admin: the provider starts as operator.
      { initialEntries: ['/'] }
    )
  )[0];
  return (
    <DataSourceProvider source={source}>
      <RoleProvider>
        <CustomizerContext value={{ openCustomizer: () => {} }}>
          <PreferencesProvider>
            <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
              <RouterProvider router={router} useTransitions={false} />
            </ConfigOverridesProvider>
          </PreferencesProvider>
        </CustomizerContext>
      </RoleProvider>
    </DataSourceProvider>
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
  fireEvent.click(screen.getByRole('button', { name: 'open settings' }));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

// A guard that comes and goes, and a reader of what the provider holds.
function Guard() {
  useRoleSwitchGuard(true);
  return null;
}
function Pending() {
  return <p data-testid="pending">{String(useRoleSwitchGuard(false).pending)}</p>;
}

function Switch() {
  const { setRole } = useRole();
  return (
    <button type="button" onClick={() => setRole!('viewer')}>
      become viewer
    </button>
  );
}

describe('a held switch', () => {
  it('is dropped when the guard unmounts, so a later guard opens no stale dialog', () => {
    const source = createSimulatorSource();
    const view = render(
      <DataSourceProvider source={source}>
        <RoleProvider>
          <Switch />
          <Guard />
        </RoleProvider>
      </DataSourceProvider>
    );
    become('viewer');
    view.rerender(
      <DataSourceProvider source={source}>
        <RoleProvider>
          <Switch />
          <Pending />
        </RoleProvider>
      </DataSourceProvider>
    );
    expect(screen.getByTestId('pending').textContent).toBe('false');
  });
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
    // Settings is the admin's: the operator lands on Profile, and the draft went with the page.
    expect(screen.getByTestId('where').textContent).toBe('/profile');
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
    expect(screen.getByTestId('where').textContent).toBe('/settings?tab=general');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(screen.getByTestId('where').textContent).toBe('/alerts');
    expect(role()).toBe('admin');
  });
});

describe('the tabs the guard knows', () => {
  const TABS = defineTabs(['a', 'b', 'c']);
  function TabHarness({ inside }: { inside?: readonly string[] }) {
    const router = useState(() =>
      createMemoryRouter(
        [
          {
            path: '/page',
            element: (
              <>
                <LeaveGuard dirty onDiscard={() => {}} tabs={TABS} within={inside} />
                <button type="button" onClick={() => void router.navigate('/page?tab=b')}>
                  go to b
                </button>
                <button type="button" onClick={() => void router.navigate('/page?tab=c')}>
                  go to c
                </button>
                <button type="button" onClick={() => void router.navigate('/other')}>
                  go elsewhere
                </button>
              </>
            ),
          },
          { path: '*', element: null },
        ],
        { initialEntries: ['/page?tab=a'] }
      )
    )[0];
    return <RouterProvider router={router} useTransitions={false} />;
  }

  it('asks on a ?tab= outside within', () => {
    render(<TabHarness inside={['a', 'b']} />);
    fireEvent.click(screen.getByRole('button', { name: 'go to c' }));
    expect(asked()).toBeInTheDocument();
  });

  it('lets a ?tab= inside within through', () => {
    render(<TabHarness inside={['a', 'b']} />);
    fireEvent.click(screen.getByRole('button', { name: 'go to b' }));
    expect(asked()).toBeNull();
  });

  it('with no within, a tab change never asks, a page change does', () => {
    render(<TabHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'go to c' }));
    expect(asked()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'go elsewhere' }));
    expect(asked()).toBeInTheDocument();
  });
});

describe('the guard on /profile', () => {
  function ProfileHarness() {
    const router = useState(() =>
      createMemoryRouter(
        [
          {
            path: '/profile',
            element: (
              <>
                <LeaveGuard dirty onDiscard={() => {}} tabs={PROFILE_TABS} />
                <button
                  type="button"
                  onClick={() => void router.navigate('/profile?tab=browser-data')}
                >
                  go to Browser data
                </button>
                <button type="button" onClick={() => void router.navigate('/alerts')}>
                  go to alerts
                </button>
              </>
            ),
          },
          { path: '*', element: null },
        ],
        { initialEntries: ['/profile?tab=node-map'] }
      )
    )[0];
    return <RouterProvider router={router} useTransitions={false} />;
  }

  it('on /profile, a tab switch asks nothing and leaving asks', () => {
    render(<ProfileHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'go to Browser data' }));
    expect(asked()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'go to alerts' }));
    expect(asked()).toBeInTheDocument();
  });
});
