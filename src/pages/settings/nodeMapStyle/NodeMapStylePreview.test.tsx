import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LAYER_LABELS, LAYER_STATES, type Layer } from '../../../components/mapLayers';
import { DEFAULT_NODE_MAP_STYLE, withLook } from '../../../components/nodeMapStyle';
import { NodeMapStylePreview } from './NodeMapStylePreview';
import { PREVIEW_SAMPLE } from './previewSample';

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];

describe('NodeMapStylePreview', () => {
  it('is labelled as a sample', () => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />);
    expect(screen.getByRole('heading', { name: 'Preview, sample nodes' })).toBeInTheDocument();
  });

  it.each(LAYERS)('shows every state of the %s layer at least once', (layer) => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer={layer} />);
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    for (const s of LAYER_STATES[layer]) {
      const item = legend.getByText(new RegExp(`^${s.label}\\b`)).closest('li') ?? document.body;
      expect(Number(/(\d+)\s*$/.exec(item.textContent ?? '')?.[1])).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps the sample fixed, with Slurm none in fn_login only', () => {
    for (const layer of LAYERS) {
      expect(PREVIEW_SAMPLE[layer].map((g) => g.group)).toEqual([
        'fn_compute',
        'fn_gpu',
        'fn_login',
      ]);
      expect(PREVIEW_SAMPLE[layer].flatMap((g) => g.states).length).toBeLessThan(60);
    }
    const withNone = PREVIEW_SAMPLE.slurm.filter((g) => g.states.includes('none'));
    expect(withNone.map((g) => g.group)).toEqual(['fn_login']);
  });

  it('names the grid after the layer', () => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />);
    expect(screen.getByLabelText('Preview of the Slurm layer')).toBeInTheDocument();
  });

  it('redraws with the style it is given', () => {
    const { rerender } = render(
      <NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />
    );
    const mixed = () => screen.getAllByRole('img', { name: /^fn_compute-\d+, Mixed/ })[0];
    const before = mixed().innerHTML + mixed().className;
    const orange = withLook(DEFAULT_NODE_MAP_STYLE, 'slurm', 'mix', {
      intent: 'orange',
      fill: 'half',
      shape: 'square',
    });
    rerender(<NodeMapStylePreview style={orange} layer="slurm" />);
    expect(mixed().innerHTML + mixed().className).not.toBe(before);
  });

  it('shows two partition bars on the Slurm layer only', () => {
    const { rerender } = render(
      <NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />
    );
    expect(screen.getAllByRole('img', { name: /Idle \d+/ })).toHaveLength(2);
    rerender(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="fed" />);
    expect(screen.queryAllByRole('img', { name: /Idle \d+/ })).toHaveLength(0);
  });

  it('shows three sample Hosts rows with their badges', () => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="fed" />);
    const table = within(screen.getByRole('table', { name: 'Sample Hosts rows' }));
    expect(table.getAllByRole('row')).toHaveLength(4);
    expect(table.getAllByText('OK').length).toBeGreaterThanOrEqual(1);
  });
});
