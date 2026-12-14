import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext } from '../../app/role';
import type { Snapshot } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { SourceTiles } from './SourceTiles';

function mount(source: DataSource = createSimulatorSource()) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
        <MemoryRouter>
          <SourceTiles />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

// The simulator with some tiles replaced.
function withTiles(change: (from: Snapshot) => Partial<Snapshot['sources']>): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        last = { from, to: { ...from, sources: { ...from.sources, ...change(from) } } };
      }
      return last.to;
    },
  };
}

const tile = (name: string) =>
  within(screen.getByRole('list', { name: 'Data sources' }))
    .getAllByRole('listitem')
    .find((li) => li.textContent?.startsWith(name)) as HTMLElement;

describe('the source tiles', () => {
  it('has no "data … ago" line and no version in the tile body', () => {
    mount();
    for (const li of within(screen.getByRole('list', { name: 'Data sources' })).getAllByRole(
      'listitem'
    )) {
      expect(li.textContent).not.toMatch(/\bdata\b.*\bago\b/);
      expect(li.textContent).not.toMatch(/\bv\d+\.\d+/);
    }
  });

  it('gives the dot a name that holds the freshness text', () => {
    mount();
    expect(
      within(tile('Slurm')).getByRole('img', {
        name: /^Data from \d\d:\d\d:\d\d, .+ ago\. Refreshes every \d+ s\. Slurm pack \d+\.\d+\.\d+\.$/,
      })
    ).toBeInTheDocument();
    expect(
      within(tile('Loki')).getByRole('img', { name: /^Last answer at \d\d:\d\d:\d\d\.$/ })
    ).toBeInTheDocument();
  });

  it('makes a source that never answered unknown, not stale', () => {
    mount(
      withTiles(() => ({
        operation: { state: 'unknown', text: 'no answer', version: null, asOf: 0, refresh: 0 },
      }))
    );
    expect(
      within(tile('Operation')).getByRole('img', { name: 'No data from this source.' })
    ).toBeInTheDocument();
    expect(within(tile('Operation')).queryByText('Stale')).toBeNull();
  });

  it('shows the tooltip when the dot is reached with the keyboard', () => {
    mount();
    const dot = within(tile('Slurm')).getByRole('img', { name: /^Data from / });
    const trigger = dot.parentElement as HTMLElement;
    expect(trigger.tabIndex).toBe(0);
    // The tooltip stays mounted while hidden: the trigger points at it, and `opacity-100` is open.
    const tip = document.getElementById(trigger.getAttribute('aria-describedby') as string);
    expect(tip).toHaveAttribute('role', 'tooltip');
    expect(tip).not.toHaveClass('opacity-100');
    act(() => trigger.focus());
    expect(tip).toHaveClass('opacity-100');
    expect(tip?.textContent).toBe(dot.getAttribute('aria-label'));
    fireEvent.keyDown(document, { key: 'Escape' });
  });
});
