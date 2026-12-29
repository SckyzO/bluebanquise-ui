import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { legendStates, type Layer, type StateKey, type TipRow } from './mapLayers';
import { presetLook } from './nodeMapStyle';
import { TipRows } from './TipRows';

const ROWS: TipRow[] = [
  {
    source: 'Supervision',
    layer: 'sup',
    state: 'maintenance',
    words: [
      { text: 'Maintenance', state: 'maintenance' },
      { text: 'error not acknowledged', state: 'error' },
    ],
  },
  { source: 'Operation', layer: 'power', state: 'ok', words: [{ text: 'On', state: 'ok' }] },
  {
    source: 'Alerts',
    layer: 'alerts',
    state: 'unknown',
    words: [{ text: 'No data yet', state: 'unknown' }],
  },
];

const LAYERS: Layer[] = ['sup', 'power', 'slurm', 'alerts'];

describe('TipRows', () => {
  it('has a mark for every state a source can say, "No data yet" included', () => {
    for (const layer of LAYERS) {
      const states = new Set<string>([...legendStates(layer).map((s) => s.key), 'unknown']);
      const rows = [...states].map((state): TipRow => {
        const words = [{ text: state, state: state as StateKey }];
        return { source: state, layer, state: state as StateKey, words };
      });
      const { container, unmount } = render(<TipRows rows={rows} />);
      expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(states.size);
      unmount();
    }
  });

  it('follows the style that the reader chose', () => {
    const nodeMapStyle = { preset: 'shapes', states: {} } as const;
    const { container } = render(
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, nodeMapStyle },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <TipRows rows={ROWS} />
      </PreferencesContext>
    );
    // All in gray: the mark keeps the shape, and the words their weight.
    expect(container.querySelector('[aria-hidden="true"]')!.firstElementChild).toHaveClass(
      ...nodeGridStateClass(presetLook('shapes', 'sup', 'maintenance')).split(' ')
    );
    expect(screen.getByText('Maintenance')).toHaveClass('font-semibold', 'text-white');
  });

  it('reads as the sources and their answers, in the order given', () => {
    const { container } = render(<TipRows rows={ROWS} />);
    expect(container).toHaveTextContent(
      'SupervisionMaintenance, error not acknowledgedOperationOnAlertsNo data yet'
    );
  });

  it('puts the mark of the map before each answer, hidden from a screen reader', () => {
    const { container } = render(<TipRows rows={ROWS} />);
    const marks = [...container.querySelectorAll('[aria-hidden="true"]')];
    expect(marks).toHaveLength(3);
    ROWS.forEach(({ layer, state }, i) => {
      const look = nodeGridStateClass(presetLook('bluebanquise', layer, state));
      expect(marks[i].firstElementChild).toHaveClass(...look.split(' '));
    });
  });

  it('gives a problem weight and color, and steps back what is fine', () => {
    const { container } = render(<TipRows rows={ROWS} />);
    expect(screen.getByText('Maintenance')).toHaveClass('font-semibold', 'text-blue-300');
    expect(screen.getByText('error not acknowledged')).toHaveClass('font-semibold', 'text-red-400');
    expect(screen.getByText('No data yet')).toHaveClass('font-semibold', 'text-white');
    expect(screen.getByText('On')).not.toHaveClass('font-semibold');
    const faded = [...container.querySelectorAll('[aria-hidden="true"]')].map((mark) =>
      mark.parentElement!.classList.contains('opacity-50')
    );
    expect(faded).toEqual([false, true, false]);
  });
});
