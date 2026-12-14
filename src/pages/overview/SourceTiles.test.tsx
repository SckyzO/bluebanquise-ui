import { STATUS_DOT } from '@sckyzo/cosmos-react';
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

  it('names the dot by its status and describes it with the freshness text', () => {
    mount();
    const slurm = within(tile('Slurm')).getByRole('img', { name: 'Slurm: data up to date' });
    // Cosmos's Tooltip points the focusable trigger, the span around the dot, at its text.
    expect(slurm.parentElement).toHaveAccessibleDescription(
      /^Data from \d\d:\d\d:\d\d, .+ ago\. Refreshes every 30 s\. Slurm pack \d+\.\d+\.\d+\.$/
    );
    const loki = within(tile('Loki')).getByRole('img', { name: 'Loki: data up to date' });
    expect(loki.parentElement).toHaveAccessibleDescription(/^Last answer at \d\d:\d\d:\d\d\.$/);
  });

  it('colors the dot by freshness, and never pulses', () => {
    mount(
      withTiles((from) => ({
        operation: { ...from.sources.operation, asOf: from.now - 10 * 60_000 },
      }))
    );
    const dot = (name: string, label: string) => {
      const el = within(tile(name)).getByRole('img', { name: label });
      expect(el.children).toHaveLength(1);
      return el.firstElementChild as HTMLElement;
    };
    expect(dot('Slurm', 'Slurm: data up to date').firstElementChild).toBeNull();
    expect(dot('Slurm', 'Slurm: data up to date').className).toContain(STATUS_DOT.OK);
    expect(dot('Operation', 'Operation: data stale').className).toContain(STATUS_DOT.WARN);
  });

  it('makes a source that never answered unknown, not stale', () => {
    mount(
      withTiles(() => ({
        operation: { state: 'unknown', text: 'no answer', version: null, asOf: 0, refresh: 0 },
      }))
    );
    const dot = within(tile('Operation')).getByRole('img', { name: 'Operation: no data' });
    expect(dot.firstElementChild?.className).toContain(STATUS_DOT.UNKNOWN);
    expect(dot.parentElement).toHaveAccessibleDescription('No data from this source.');
    expect(within(tile('Operation')).queryByText('Stale')).toBeNull();
  });

  it('shows the tooltip when the dot is reached with the keyboard', () => {
    mount();
    const dot = within(tile('Slurm')).getByRole('img', { name: 'Slurm: data up to date' });
    const trigger = dot.parentElement as HTMLElement;
    expect(trigger.tabIndex).toBe(0);
    // The tooltip stays mounted while hidden: the trigger points at it, and `opacity-100` is open.
    const tip = document.getElementById(trigger.getAttribute('aria-describedby') as string);
    expect(tip).toHaveAttribute('role', 'tooltip');
    expect(tip).not.toHaveClass('opacity-100');
    act(() => trigger.focus());
    expect(tip).toHaveClass('opacity-100');
    expect(tip?.textContent).toMatch(/^Data from /);
    fireEvent.keyDown(document, { key: 'Escape' });
  });
});
