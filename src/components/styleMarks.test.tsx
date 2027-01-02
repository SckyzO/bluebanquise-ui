// The marks beside the map that follow its style: the stage of an issue, the dot before an age and the
// mark of an error under maintenance.
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext, type PreferencesContextValue } from '../app/preferencesContext';
import { roleValue, RoleContext } from '../app/role';
import { DataSourceProvider } from '../data/source';
import { LateAge, StageCell } from '../pages/operations/itemCells';
import { StageCounters } from '../pages/operations/StageCounters';
import type { Row, Stages } from '../pages/operations/stages';
import type { Stage } from '../pages/operations/types';
import { createSimulatorSource } from '../sim';
import { MemoryRouter } from 'react-router';
import { ClusterMap } from './ClusterMap';
import { NodeMark } from './maps/NodeMark';
import { markersOf, PRESET_IDS, type PresetId } from './nodeMapStyle';

const STAGES: Stage[] = ['detected', 'taken', 'maintenance', 'back'];
const HOUR = 3_600_000;

const styled = (preset: PresetId, children: ReactNode) =>
  render(
    <PreferencesContext
      value={
        {
          preferences: { ...DEFAULT_PREFERENCES, nodeMapStyle: { preset, states: {} } },
        } as PreferencesContextValue
      }
    >
      {children}
    </PreferencesContext>
  );

/** What a class list makes of the red, the amber, the blue and the green of Tailwind. */
const remaps = (el: Element | null) =>
  Object.fromEntries(
    [
      ...(el?.className.matchAll(/\[--color-(red|amber|blue|green)-500:var\(([\w-]+)\)\]/g) ?? []),
    ].map(([, from, to]) => [from, to])
  );

const EXPECTED: Record<PresetId, Record<string, string>> = {
  bluebanquise: {},
  colorblind: { red: '--color-category-orange', green: '--color-blue-500' },
  contrast: { green: '--tile-gray-fine' },
  shapes: {
    red: '--tile-gray-strongest',
    amber: '--tile-gray-strong',
    blue: '--tile-gray-free',
    green: '--tile-gray-fine',
  },
};

describe.each(PRESET_IDS)('with %s', (preset) => {
  it('the dot before an age has the colors of the style', () => {
    styled(
      preset,
      <p data-testid="ages">
        <LateAge ms={1000} />
        <LateAge ms={100 * HOUR} />
      </p>
    );
    const dots = screen.getByTestId('ages').querySelectorAll('[aria-hidden="true"]');
    expect([...dots].map((d) => /bg-\w+-500/.exec(d.className)?.[0])).toEqual([
      'bg-green-500',
      'bg-red-500',
    ]);
    for (const dot of dots) expect(remaps(dot)).toEqual(EXPECTED[preset]);
  });

  it('the dots of the stages have them too', () => {
    const counter = (label: string) => ({ label, count: 1, line: '', overdue: false });
    const counters = Object.fromEntries(
      STAGES.map((s) => [s, counter(s)])
    ) as unknown as Stages['counters'];
    styled(preset, <StageCounters counters={counters} stage={null} onStage={() => {}} />);
    expect(remaps(screen.getByRole('group', { name: 'Stages' }))).toEqual(EXPECTED[preset]);
  });

  it('the label of a stage has no red nor green it should not', () => {
    styled(
      preset,
      <>
        {STAGES.map((stage) => (
          <StageCell key={stage} row={{ stage, who: { mine: false } } as Row} />
        ))}
      </>
    );
    const color = (word: string) => {
      const badge = screen.getByText(word).closest('[class*="bg-"]')!;
      const name = /bg-(\w+)-/.exec(badge.className)![1];
      // Each red of the badge, its light background among them.
      const isOrange = [100, 400, 500, 700].every((rank) =>
        badge.parentElement!.className.includes(`[--color-red-${rank}:var(--color-orange-`)
      );
      return name === 'red' && isOrange ? 'orange' : name;
    };
    expect(['Detected', 'Assigned', 'Maintenance', 'Back'].map(color)).toEqual(
      {
        bluebanquise: ['red', 'amber', 'blue', 'green'],
        colorblind: ['orange', 'amber', 'amber', 'blue'],
        contrast: ['red', 'amber', 'blue', 'gray'],
        shapes: ['gray', 'gray', 'gray', 'gray'],
      }[preset]
    );
  });

  it('an error under maintenance has the color of an error, and is a diamond but by default', () => {
    expect(markersOf(preset, 'fed')).toEqual([
      {
        id: 'hidden-error',
        label: 'Error under maintenance',
        intent: {
          bluebanquise: 'danger',
          colorblind: 'orange',
          contrast: 'danger',
          shapes: 'neutral',
        }[preset],
      },
    ]);
    expect(markersOf(preset, 'sup')).toEqual([]);
    const { container } = styled(
      preset,
      <NodeMark look={{ intent: 'info', fill: 'hatched', shape: 'square' }} dot />
    );
    const dot = container.querySelector('.absolute')!;
    expect(dot.className).toContain('bg-red-500');
    expect(remaps(dot)).toEqual(EXPECTED[preset]);
    expect(dot.className.includes('rotate-45')).toBe(preset !== 'bluebanquise');
    expect(dot.className.includes('rounded-full')).toBe(preset === 'bluebanquise');
  });
});

describe('the mark of an error under maintenance on the map', () => {
  // The map of Cosmos draws it, with no name of its own to find it by: these are the classes that
  // the diamond of the other styles hangs on.
  it.each(PRESET_IDS)('is found in the map and in its legend, with %s', (preset) => {
    const source = createSimulatorSource();
    styled(
      preset,
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, source.can, () => {})}>
          <MemoryRouter>
            <ClusterMap layer="fed" groups={['fn_compute']} />
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    );
    const cell = screen.getByRole('button', { name: 'c017, Maintenance, error under maintenance' });
    expect(cell.querySelectorAll('.m-auto.size-2.rounded-full')).toHaveLength(1);
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    const entry = legend.getByText(/Error under maintenance/).closest('li')!;
    expect(entry.querySelectorAll('.m-auto.size-2.rounded-full')).toHaveLength(1);
    const map = cell.closest('[class*="rotate-45"]');
    expect(map !== null).toBe(preset !== 'bluebanquise');
  });
});
