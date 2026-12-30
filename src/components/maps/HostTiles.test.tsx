import { nodeGridStateClass, toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import type { Snapshot } from '../../data/model';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { handTicked } from '../../test-ticks';
import type { Layer } from '../mapLayers';
import { StateMark } from '../StateMark';
import { HostTiles } from './HostTiles';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-react')>();
  return { ...actual, toast: Object.assign(vi.fn(), { warning: vi.fn() }) };
});

// One mark per tile, drawn when its tile is: it counts the tiles drawn again.
vi.mock('../StateMark', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../StateMark')>();
  return { StateMark: vi.fn(actual.StateMark) };
});

afterEach(() => vi.clearAllMocks());

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const DRAINED = '[jdoe] DIMM B2 swap';

/** The demo at 20 hosts, with c01 drained by hand and c02 running one job. */
function draw({
  role = 'operator',
  layer = 'fed',
  groups,
  picked,
  onHostClick,
  change = (s) => s,
}: {
  role?: Role;
  layer?: Layer;
  groups?: string[];
  picked?: ReadonlySet<string>;
  onHostClick?: (name: string) => void;
  change?: (s: Snapshot) => Snapshot;
} = {}) {
  const { source, tick } = handTicked(createSimulatorSource(createWorld(NOW, undefined, 'small')));
  tick((s) =>
    change({
      ...s,
      hosts: s.hosts.map((h) =>
        h.name === 'c01'
          ? { ...h, fed: 'maintenance', hiddenError: false, slurm: 'drain', slurmReason: DRAINED }
          : h.name === 'c02'
            ? { ...h, fed: 'ok', hiddenError: false, slurm: 'alloc', slurmReason: '', failed: [] }
            : h
      ),
      jobs: {
        ...s.jobs,
        running: [{ ...s.jobs.running[0]!, name: 'train_llm', nodes: 'c[01-02]' }],
      },
    })
  );
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <MemoryRouter>
          <Routes>
            <Route
              path="/"
              element={
                <HostTiles
                  layer={layer}
                  groups={groups}
                  picked={picked}
                  onHostClick={onHostClick}
                />
              }
            />
            <Route path="/hosts/:name" element={<p>Host page</p>} />
          </Routes>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { tick };
}

const link = (name: string) => screen.getByRole('link', { name: new RegExp(`^${name},`) });

describe('HostTiles', () => {
  it('says the name, the state and what each host does, the whole as title', () => {
    draw();
    expect(screen.getAllByRole('link')).toHaveLength(20);
    const drained = link('c01');
    expect(drained).toHaveAccessibleName('c01, Maintenance, DIMM B2 swap');
    // As a reader says it: the words of the tile, apart, are in its name.
    expect(drained.textContent).toBe('c01 Maintenance DIMM B2 swap');
    const why = within(drained).getByText('DIMM B2 swap');
    expect(why).toHaveAttribute('title', 'DIMM B2 swap');
    expect(why).toHaveClass('truncate');
    expect(link('c02')).toHaveAccessibleName('c02, OK, train_llm');
  });

  it('hands the name of the tile clicked, which is pressed while its host is picked', () => {
    const onHostClick = vi.fn();
    draw({ layer: 'slurm', groups: ['fn_compute'], picked: new Set(['c01']), onHostClick });
    expect(screen.queryByRole('link')).toBeNull();
    const tile = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
    expect(tile('c01')).toHaveAccessibleName('c01, Drained, DIMM B2 swap');
    expect(tile('c01')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('c02')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(tile('c02'));
    expect(onHostClick).toHaveBeenCalledExactlyOnceWith('c02');
  });

  it('keeps the link of a host that is not in Slurm, as nothing can drain it', () => {
    draw({
      layer: 'slurm',
      groups: ['fn_compute'],
      onHostClick: vi.fn(),
      change: (s) => ({
        ...s,
        hosts: s.hosts.map((h) => (h.name === 'c03' ? { ...h, slurm: null } : h)),
      }),
    });
    expect(screen.getAllByRole('link')).toEqual([link('c03')]);
    expect(screen.getAllByRole('button')).toHaveLength(11);
  });

  it('draws the mark of the state on the layer', () => {
    draw();
    const mark = link('c02').querySelector('[aria-hidden] > span')!;
    expect(mark.className).toContain(nodeGridStateClass({ intent: 'success', fill: 'solid' }));
  });

  it('shows all of a tile to the keyboard, whose focus shows no title', () => {
    draw();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.focus(link('c01'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('c01, Maintenance, DIMM B2 swap');
    fireEvent.blur(link('c01'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('lists the hosts by function group, each a link to its page', () => {
    draw();
    const compute = screen.getByRole('list', { name: 'fn_compute, 12 hosts' });
    expect(within(compute).getAllByRole('link')).toHaveLength(12);
    expect(screen.getByRole('list', { name: 'fn_management, 1 host' })).toBeInTheDocument();
    fireEvent.click(link('c01'));
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('draws the groups given alone', () => {
    draw({ groups: ['fn_gpu'] });
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });

  it('marks an error that a maintenance hides', () => {
    draw({
      change: (s) => ({
        ...s,
        hosts: s.hosts.map((h) => (h.name === 'c01' ? { ...h, hiddenError: true } : h)),
      }),
    });
    expect(link('c01')).toHaveAccessibleName(
      'c01, Maintenance, DIMM B2 swap, error under maintenance'
    );
  });

  it('says that a layer waits for its first answer', () => {
    draw({
      layer: 'alerts',
      change: (s) => ({ ...s, reads: { ...s.reads, alerts: { ...s.reads.alerts, asOf: null } } }),
    });
    expect(link('c02')).toHaveAccessibleName('c02, No data yet, train_llm');
    const disc = link('c02').querySelector('[aria-hidden] > span')!;
    expect(disc.className).toContain('rounded-full');
    expect(disc.className).toContain(nodeGridStateClass({ intent: 'neutral', fill: 'solid' }));
  });

  it('gives a viewer the name and the state alone, and says why a host does not open', () => {
    draw({ role: 'viewer' });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    const tile = screen.getByRole('button', { name: 'c01, Maintenance' });
    expect(tile).toHaveTextContent(/^c01 Maintenance$/);
    expect(document.body.innerHTML).not.toContain('DIMM');
    expect(document.body.innerHTML).not.toContain('train_llm');
    fireEvent.focus(tile);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.click(tile);
    expect(toast.warning).toHaveBeenCalledWith('Operator level needed', {
      description:
        'Viewers see the overview and the map. Host pages need the operator level, as in the BlueBanquise packs.',
    });
  });

  it('draws again the tile that changed alone', () => {
    const { tick } = draw();
    vi.mocked(StateMark).mockClear();
    act(() => tick());
    expect(StateMark).not.toHaveBeenCalled();
    act(() =>
      tick((s) => ({
        ...s,
        hosts: s.hosts.map((h) => (h.name === 'c02' ? { ...h, fed: 'unknown' as const } : h)),
      }))
    );
    expect(StateMark).toHaveBeenCalledTimes(1);
    expect(link('c02')).toHaveAccessibleName('c02, Unknown or old data, train_llm');
  });
});
