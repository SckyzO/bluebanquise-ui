import { Sidebar, toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { RoleContext, type Role } from './role';
import { WatchList } from './WatchList';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function renderList(role: Role, { compact = false } = {}) {
  return render(
    <DataSourceProvider source={createSimulatorSource()}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter>
          <Routes>
            <Route
              path="/"
              element={
                <Sidebar variant={compact ? 'compact' : 'default'}>
                  <WatchList compact={compact} />
                </Sidebar>
              }
            />
            <Route path="/hosts/:name" element={<p>Host page</p>} />
          </Routes>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

describe('WatchList', () => {
  it('lists the hosts that need a look, 6 at most, with their state in words', () => {
    renderList('operator');
    expect(screen.getByText('Watch list')).toBeInTheDocument();
    const hosts = screen.getAllByRole('button', { name: /^c\d+|^[a-z]+\d+/ });
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.length).toBeLessThanOrEqual(6);
  });

  it('keeps the state word off the icon in the compact sidebar, for screen readers only', () => {
    renderList('operator', { compact: true });
    // The compact sidebar pins a badge on the corner of the icon: room for a count, not a word.
    const word = screen.getAllByText('Error')[0] as HTMLElement;
    expect(word).toHaveClass('sr-only');
    expect(screen.getAllByRole('button', { name: /Error/ }).length).toBeGreaterThan(0);
  });

  it('ends with a link to every host that needs a look, on the Hosts page', () => {
    renderList('viewer');
    expect(screen.getByRole('link', { name: /^See all \d+$/ })).toHaveAttribute(
      'href',
      '/hosts?state=error,unknown,maintenance'
    );
  });

  it('counts every host that needs a look at the end of its title, past the 6 it lists', () => {
    renderList('viewer');
    const seeAll = screen.getByRole('link', { name: /^See all \d+$/ });
    const total = seeAll.textContent!.replace('See all ', '');
    const title = screen.getByText('Watch list').parentElement!;
    expect(title.querySelector('[data-sidebar-section-badge]')).toHaveTextContent(
      new RegExp(`^${total}$`)
    );
  });

  it('opens the host page for an operator', () => {
    renderList('operator');
    fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('shows a toast to a viewer', () => {
    renderList('viewer');
    fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
    expect(toast.warning).toHaveBeenCalledWith('Operator level needed', expect.anything());
    expect(screen.queryByText('Host page')).not.toBeInTheDocument();
  });
});
