import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { filterInput } from '../../app/shortcuts';
import { ListSearch } from './ListSearch';

function Bench() {
  const [text, setText] = useState('');
  return <ListSearch aria-label="Search the racks" value={text} onChange={setText} />;
}

const field = () => screen.getByRole('textbox', { name: 'Search the racks' });
const cross = () => screen.queryByRole('button', { name: 'Clear search' });

describe('ListSearch', () => {
  afterEach(cleanup);

  it('has a cross once it holds a text, which empties it and gives it the focus back', () => {
    render(<Bench />);
    expect(cross()).toBeNull();
    fireEvent.change(field(), { target: { value: 'r01' } });
    fireEvent.click(cross()!);
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
    expect(cross()).toBeNull();
  });

  it('is what the / key reaches', () => {
    render(<Bench />);
    expect(filterInput()).toBe(field());
  });
});
