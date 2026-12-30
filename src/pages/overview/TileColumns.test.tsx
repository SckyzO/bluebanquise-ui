import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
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

it('has the number over a column and its label under it', () => {
  const { container } = render(
    <TileColumns columns={[column('a', 4), column('b', 0)]} labels={['< 1 h', '> 1 d']} />
  );
  expect(drawn(container)).toEqual(['26px']);
  expect(screen.getByTitle('a')).toHaveTextContent('4');
  expect(screen.getByTitle('b')).toHaveTextContent(/^$/);
  expect(screen.getByText('> 1 d')).toBeInTheDocument();
});

it('has a line under an hour with nothing, and none under a hole', () => {
  const { container } = render(<TileColumns columns={[column('quiet', 0), null]} />);
  expect(screen.getByTitle('quiet')).toHaveClass('border-b');
  const hole = container.querySelector('[data-columns] > span')!.lastElementChild;
  expect(hole).not.toHaveClass('border-b');
  expect(hole).not.toHaveAttribute('title');
});
