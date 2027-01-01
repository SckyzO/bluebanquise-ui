import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import type { Column } from './mixed';
import { TileColumns } from './TileColumns';

const column = (title: string, value: number): Column => ({
  title,
  parts: value === 0 ? [] : [{ label: 'Down', value, tone: 'bad', shape: 'diamond' }],
});
const drawn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-column]')].map((c) => c.style.height);

it('draws the columns on one scale, 40 px high', () => {
  const { container } = render(<TileColumns columns={[column('a', 10), column('b', 5)]} />);
  expect(drawn(container)).toEqual(['39px', '19.5px']);
  expect(screen.getByTitle('a').parentElement).toHaveStyle({ height: '40px' });
});

it('draws each at its full height, for shares', () => {
  const { container } = render(<TileColumns columns={[column('a', 10), column('b', 5)]} whole />);
  expect(drawn(container)).toEqual(['39px', '39px']);
});

it('takes the colors of the style, a maintenance with its stripes', () => {
  const config = { ...DEFAULT_CONFIG, nodeMapStyle: { preset: 'contrast' as const, states: {} } };
  const parts: Column['parts'] = [
    { label: 'Nobody', value: 1, tone: 'bad', shape: 'diamond' },
    { label: 'Maint.', value: 1, tone: 'free', shape: 'hatched' },
  ];
  const { container } = render(
    <ConfigContext value={{ config, warning: null }}>
      <TileColumns columns={[{ title: 'a', parts }]} />
    </ConfigContext>
  );
  const [bad, maintenance] = [...container.querySelector('[data-column]')!.children].map(
    (part) => (part as HTMLElement).style
  );
  expect(bad!.backgroundColor).toContain('red');
  expect(bad!.backgroundImage).toBe('');
  expect(maintenance!.backgroundColor).toContain('gray');
  expect(maintenance!.backgroundImage).toContain('gradient');
});

it('has the number over a column and its label under it', () => {
  const { container } = render(
    <TileColumns columns={[column('a', 4), column('b', 0)]} labels={['< 1 h', '> 1 d']} />
  );
  expect(drawn(container)).toEqual(['26px']);
  expect(screen.getByTitle('a')).toHaveTextContent('4');
  expect(screen.getByTitle('b')).toHaveTextContent(/^$/);
  expect(screen.getByText('> 1 d')).toBeInTheDocument();
});

it('leaves no space between the columns when they need it all', () => {
  // Two racks of 72 nodes, in a tile of about 150 px: a space of 1 px would leave nothing to see.
  const spaceOf = (count: number) => {
    const columns = Array.from({ length: count }, (_, i) => column(`n${i}`, 1));
    const { unmount } = render(<TileColumns columns={columns} whole />);
    const { paddingInline } = screen.getByTitle('n0').style;
    unmount();
    return paddingInline;
  };
  expect([40, 60, 144].map(spaceOf)).toEqual(['1px', '0.5px', '0px']);
});

it('has a line under an hour with nothing, and none under a hole', () => {
  const { container } = render(<TileColumns columns={[column('quiet', 0), null]} />);
  expect(screen.getByTitle('quiet')).toHaveClass('border-b');
  const hole = container.querySelector('[data-columns] > span')!.lastElementChild;
  expect(hole).not.toHaveClass('border-b');
  expect(hole).not.toHaveAttribute('title');
});
