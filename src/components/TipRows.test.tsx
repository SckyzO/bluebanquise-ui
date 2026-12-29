import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TipRow } from './mapLayers';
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

describe('TipRows', () => {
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
    render(<TipRows rows={ROWS} />);
    expect(screen.getByText('Maintenance')).toHaveClass('font-semibold', 'text-blue-300');
    expect(screen.getByText('error not acknowledged')).toHaveClass('font-semibold', 'text-red-400');
    expect(screen.getByText('No data yet')).toHaveClass('font-semibold', 'text-white');
    expect(screen.getByText('On')).not.toHaveClass('font-semibold');
  });
});
