import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TileBar, TileMeter } from './TileBar';
import type { TilePart } from './tileParts';

const NODES: TilePart[] = [
  { label: 'Working', value: 447, tone: 'good', shape: 'square' },
  { label: 'Down', value: 1, tone: 'bad', shape: 'diamond' },
];
const track = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-track]')!;

describe('TileBar', () => {
  it('gives each part its share, and never less than 3 px', () => {
    const { container } = render(<TileBar parts={NODES} legend />);
    const drawn = [...track(container).children] as HTMLElement[];
    expect(drawn.map((part) => part.style.flexGrow)).toEqual(['447', '1']);
    expect(drawn.map((part) => part.style.minWidth)).toEqual(['3px', '3px']);
    expect(drawn[1]!.style.backgroundColor).toContain('red');
  });

  it('is an empty track with no part, and says nothing', () => {
    const { container } = render(<TileBar parts={[]} legend />);
    expect(track(container)).toBeEmptyDOMElement();
    expect(container).toHaveTextContent(/^$/);
  });

  it('names each part in its legend, which is left out on demand', () => {
    const { rerender } = render(<TileBar parts={NODES} legend />);
    expect(screen.getByText('Working')).toBeInTheDocument();
    rerender(<TileBar parts={NODES} legend={false} />);
    expect(screen.queryByText('Working')).toBeNull();
  });

  it('marks in the legend the tones that are no state too', () => {
    const cpu: TilePart[] = [{ label: 'Allocated', value: 81, tone: 'cpu', shape: 'square' }];
    render(<TileBar parts={cpu} legend />);
    const mark = screen.getByText('Allocated').previousElementSibling as HTMLElement;
    expect(mark.style.backgroundColor).toContain('brand');
  });

  it.each([true, false])('is read in words, once, with its legend %s', (legend) => {
    render(
      <a href="/slurm">
        <TileBar parts={NODES} legend={legend} />
      </a>
    );
    expect(screen.getByRole('link')).toHaveAccessibleName('Working 447, Down 1');
  });
});

describe('TileMeter', () => {
  it('fills its share, with what is free under it', () => {
    const { container, rerender } = render(<TileMeter value={81} tone="cpu" free />);
    expect((track(container).firstElementChild as HTMLElement).style.width).toBe('81%');
    expect(container).toHaveTextContent(/^19 % free$/);
    rerender(<TileMeter value={81} tone="cpu" free={false} />);
    expect(container).toHaveTextContent(/^$/);
  });
});
