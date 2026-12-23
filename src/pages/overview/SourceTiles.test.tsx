import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import { MissingContext, type SitePart } from '../../app/site';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ReadFailure, Snapshot, SourceTile } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { SourceTiles } from './SourceTiles';

function mount(source: DataSource = createSimulatorSource(), missing: readonly SitePart[] = []) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
        <MissingContext value={missing}>
          <MemoryRouter>
            <SourceTiles />
          </MemoryRouter>
        </MissingContext>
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

const NEVER: SourceTile = {
  state: 'unknown',
  text: '',
  version: null,
  asOf: 0,
  refresh: null,
  failure: null,
};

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

  it('says "Updated … ago" in a fresh tile, with the time of the data in its tooltip', () => {
    mount();
    const li = tile('Slurm');
    expect(li.textContent).toMatch(/Updated (just now|\d+ seconds? ago)/);
    const time = li.querySelector('time') as HTMLElement;
    const tip = document.getElementById(time.getAttribute('aria-describedby') as string);
    expect(tip).toHaveAttribute('role', 'tooltip');
    // The tooltip is in the browser's locale: 13:04:56 in one, 1:04:56 PM in another.
    expect(tip?.textContent).toMatch(/\b\d{1,2}:\d\d:\d\d\b/);
  });

  it('says "Stale" and shows no state badge when the data stopped coming in', () => {
    mount(
      withTiles((from) => ({
        operation: { ...from.sources.operation, asOf: from.now - 10 * 60_000 },
      }))
    );
    // The time is its own element, so the badge's text is read whole.
    const badge = within(tile('Operation')).getByText(/^Stale/);
    expect(badge.textContent).toBe('Stale, updated 10 minutes ago');
    expect(within(tile('Operation')).queryByText(/^Updated/)).toBeNull();
    expect(within(tile('Operation')).queryByText('OK')).toBeNull();
  });

  it('is fresh at exactly three refresh periods and stale 1 ms later', () => {
    const at = (age: number) =>
      withTiles((from) => ({
        slurm: { ...from.sources.slurm, asOf: from.now - age, refresh: 30 },
      }));
    const first = mount(at(90_000));
    expect(within(tile('Slurm')).getByText(/^Updated/)).toBeInTheDocument();
    first.unmount();
    mount(at(90_001));
    expect(within(tile('Slurm')).getByText(/^Stale/)).toBeInTheDocument();
  });

  it('says "No data yet", never a date, for a source that never answered', () => {
    mount(
      withTiles(() => ({
        operation: NEVER,
      }))
    );
    const li = tile('Operation');
    expect(within(li).getByText('No data yet')).toBeInTheDocument();
    expect(li.textContent).not.toMatch(/1970|ago|Stale/);
    expect(within(li).queryByText('UNKNOWN')).toBeNull();
  });

  it('says "Not connected yet" for a source that BBUI has no code for, and nothing of its state', () => {
    mount(
      withTiles(() => ({ loki: NEVER })),
      ['loki', 'slurmrestd']
    );
    const li = tile('Loki');
    expect(within(li).getByText('Not connected yet')).toBeInTheDocument();
    expect(li).not.toHaveTextContent(/No data yet|Unknown|OK/);
    expect(screen.getAllByText('Not connected yet')).toHaveLength(1);
  });

  describe('when a read has failed', () => {
    const failure = (kind: ReadFailure['kind']): ReadFailure => ({
      kind,
      message: 'invalid parameter "query": parse error',
      since: 0,
      count: 2,
    });
    const failed = (kind: ReadFailure['kind'], over: Partial<SourceTile> = {}) =>
      mount(
        withTiles((from) => ({
          prometheus: {
            ...from.sources.prometheus,
            state: 'unknown',
            text: '3 pending',
            failure: failure(kind),
            ...over,
          },
        }))
      );
    const text = () => tile('Prometheus').querySelector('p')!;

    it('says that the account cannot read a source that refuses it', () => {
      failed('refused');
      expect(text()).toHaveTextContent(/^Your account cannot read Prometheus\.$/);
      expect(text()).toHaveAttribute('title', 'Your account cannot read Prometheus.');
    });

    it('says so of a source that has refused it from the start', () => {
      failed('refused', { asOf: 0, text: '' });
      expect(within(tile('Prometheus')).getByText('No data yet')).toBeInTheDocument();
      expect(text()).toHaveTextContent(/^Your account cannot read Prometheus\.$/);
    });

    it('gives the sentence of the tool for a question it rejects', () => {
      failed('rejected');
      expect(text()).toHaveTextContent('invalid parameter "query": parse error');
    });

    it.each(['down', 'unreadable'] as const)('keeps the last text of one that is %s', (kind) => {
      failed(kind);
      expect(text()).toHaveTextContent(/^3 pending$/);
    });
  });

  it("puts a pack's refresh period and version in the info mark after its title", () => {
    mount();
    const slurm = within(tile('Slurm')).getByRole('button', { name: 'About Slurm refresh' });
    expect(slurm).toHaveAccessibleDescription(
      /^Refreshes every 30 s\. Slurm pack \d+\.\d+\.\d+\.$/
    );
    expect(within(tile('Loki')).queryByRole('button', { name: /^About .* refresh$/ })).toBeNull();
  });

  it('has no info mark on a pack that never answered: its refresh period is not known', () => {
    mount(withTiles(() => ({ operation: NEVER })));
    const mark = (pack: string) =>
      within(tile(pack)).queryByRole('button', { name: `About ${pack} refresh` });
    expect(mark('Operation')).toBeNull();
    expect(mark('Slurm')).toBeInTheDocument();
  });

  it("names each pack tile's info mark after its tile", () => {
    mount();
    for (const pack of ['Supervision', 'Operation', 'Slurm']) {
      expect(
        within(tile(pack)).getByRole('button', { name: `About ${pack} refresh` })
      ).toBeInTheDocument();
    }
  });
});
