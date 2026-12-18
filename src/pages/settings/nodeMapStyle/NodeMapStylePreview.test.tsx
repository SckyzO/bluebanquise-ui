import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LAYER_LABELS, LAYER_STATES, type Layer } from '../../../components/mapLayers';
import { DEFAULT_NODE_MAP_STYLE, lookOf, withLook } from '../../../components/nodeMapStyle';
import { NodeMapStylePreview } from './NodeMapStylePreview';
import { PREVIEW_HOSTS, PREVIEW_PARTITIONS, PREVIEW_SAMPLE } from './previewSample';

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];

describe('NodeMapStylePreview', () => {
  it('frames the preview and says the nodes are a sample', () => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />);
    expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument();
    expect(screen.getByText('Sample nodes, not live data')).toBeInTheDocument();
  });

  it('draws the grid as a card', () => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />);
    const grid = screen.getByLabelText('Preview of the Slurm layer');
    // In jsdom `card` only shows as the frame classes on the grid group: no extra role or heading.
    expect(grid).toHaveAttribute('role', 'group');
    expect(grid.className).toMatch(/\brounded-2xl\b/);
    expect(grid.className).toMatch(/\bborder\b/);
  });

  it('lets the partition bars take the full width', () => {
    const { container } = render(
      <NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer="slurm" />
    );
    // The totals below carry the test; this only guards the capped width.
    expect(container.querySelector('.max-w-72')).toBeNull();
    const rows = within(screen.getByRole('list', { name: 'Sample partitions' })).getAllByRole(
      'listitem'
    );
    expect(rows).toHaveLength(PREVIEW_PARTITIONS.length);
    PREVIEW_PARTITIONS.forEach((p, i) => {
      const total = Object.values(p.counts).reduce((a, b) => a + b, 0);
      expect(rows[i].lastElementChild?.textContent).toMatch(new RegExp(`^${total} nodes$`));
    });
  });

  it.each(LAYERS)('shows every state of the %s layer at least once', (layer) => {
    render(<NodeMapStylePreview style={DEFAULT_NODE_MAP_STYLE} layer={layer} />);
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    for (const s of LAYER_STATES[layer]) {
      const item = legend.getByText(new RegExp(`^${s.label}\\b`)).closest('li');
      expect(item).not.toBeNull();
      expect(Number(/(\d+)\s*$/.exec(item?.textContent ?? '')?.[1])).toBeGreaterThanOrEqual(1);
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

  it('keeps the sample partitions within their groups and covers every Slurm state', () => {
    const size = (group: string) =>
      PREVIEW_SAMPLE.slurm.find((g) => g.group === group)?.states.length ?? 0;
    const total = (name: string) =>
      Object.values(PREVIEW_PARTITIONS.find((p) => p.name === name)?.counts ?? {}).reduce(
        (a, b) => a + b,
        0
      );
    expect(total('compute')).toBeLessThanOrEqual(size('fn_compute'));
    expect(total('gpu')).toBeLessThanOrEqual(size('fn_gpu'));
    const seen = new Set(
      PREVIEW_PARTITIONS.flatMap((p) =>
        Object.entries(p.counts)
          .filter(([, n]) => n > 0)
          .map(([k]) => k)
      )
    );
    expect([...seen].sort()).toEqual(['alloc', 'down', 'drain', 'idle', 'mix', 'unknown']);
  });

  it('shows three sample Hosts rows, one badge per cell, drawn with the given style', () => {
    const style = withLook(DEFAULT_NODE_MAP_STYLE, 'slurm', 'mix', {
      intent: 'orange',
      fill: 'half',
      shape: 'square',
    });
    render(<NodeMapStylePreview style={style} layer="fed" />);
    const table = within(screen.getByRole('table', { name: 'Sample Hosts rows' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Host',
      'Federated',
      'Supervision',
      'Slurm',
    ]);
    const rows = table.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    const layers = ['fed', 'sup', 'slurm'] as const;
    PREVIEW_HOSTS.forEach((host, r) => {
      const cells = within(rows[r]).getAllByRole('cell').slice(1);
      expect(cells).toHaveLength(3);
      cells.forEach((cell, c) => {
        const marks = cell.querySelectorAll('.forced-color-adjust-none');
        expect(marks).toHaveLength(1);
        const state = host[layers[c]];
        const want = nodeGridStateClass(lookOf(style, layers[c], state))
          .trim()
          .split(/\s+/);
        for (const token of want) expect(marks[0].classList.contains(token)).toBe(true);
      });
    });
    expect(table.getByText('Mixed').closest('td')).not.toBeNull();
  });
});
