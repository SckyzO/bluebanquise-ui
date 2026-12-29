import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ActionJob, Snapshot } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { RecentActions } from './RecentActions';

const job = (n: number): ActionJob => ({
  id: `job${String(n).padStart(3, '0')}`,
  pack: 'supervision',
  action: 'probe',
  hosts: ['c001'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  message: '',
  started: 1000 + n,
  ended: 2000 + n,
  done: 1,
  results: { c001: { ok: true, detail: '' } },
});

// The simulator, with 30 actions; the same snapshot object while the world has not moved.
function withActions(count: number): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        last = { from, to: { ...from, actions: Array.from({ length: count }, (_, i) => job(i)) } };
      }
      return last.to;
    },
  };
}

function renderRecent() {
  return render(
    <DataSourceProvider source={withActions(30)}>
      <PreferencesProvider>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, null)}>
          <MemoryRouter>
            <RecentActions />
          </MemoryRouter>
        </RoleContext>
      </PreferencesProvider>
    </DataSourceProvider>
  );
}

const dataRows = () => screen.getAllByRole('row').length - 1;

describe('RecentActions', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('names Supervision too on a source that can act', () => {
    renderRecent();
    expect(
      screen.getByText(
        'Jobs of the Supervision, Operation and Slurm packs, with who asked for them'
      )
    ).toBeInTheDocument();
  });

  it('shows 10 rows by default', () => {
    renderRecent();
    expect(dataRows()).toBe(10);
  });

  it('20 picked shows 20, and still does after a remount', () => {
    const first = renderRecent();
    fireEvent.change(screen.getByRole('combobox', { name: /rows per page/i }), {
      target: { value: '20' },
    });
    expect(dataRows()).toBe(20);
    first.unmount();
    renderRecent();
    expect(dataRows()).toBe(20);
  });
});
