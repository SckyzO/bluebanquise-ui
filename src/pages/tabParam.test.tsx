import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router';
import { describe, expect, it } from 'vitest';
import { defineTabs, useTabParam } from './tabParam';

const TABS = defineTabs(['one', 'two', 'three']);

function Probe() {
  const [tab, setTab] = useTabParam(TABS);
  const { search } = useLocation();
  const navigation = useNavigationType();
  return (
    <>
      <p data-testid="tab">{tab}</p>
      <p data-testid="search">{search}</p>
      <p data-testid="navigation">{navigation}</p>
      <button type="button" onClick={() => setTab('three')}>
        pick three
      </button>
    </>
  );
}

describe('defineTabs', () => {
  it('of gives the first key for null and for an unknown value', () => {
    expect(TABS.of(null)).toBe('one');
    expect(TABS.of('nope')).toBe('one');
    expect(TABS.of('two')).toBe('two');
  });
});

describe('useTabParam', () => {
  it('the setter replaces the entry and keeps range=1h', () => {
    render(
      <MemoryRouter initialEntries={['/p?range=1h&tab=two']}>
        <Probe />
      </MemoryRouter>
    );
    expect(screen.getByTestId('tab').textContent).toBe('two');
    fireEvent.click(screen.getByRole('button', { name: 'pick three' }));
    expect(screen.getByTestId('tab').textContent).toBe('three');
    const params = new URLSearchParams(screen.getByTestId('search').textContent ?? '');
    expect(params.get('range')).toBe('1h');
    expect(params.get('tab')).toBe('three');
    expect(screen.getByTestId('navigation').textContent).toBe('REPLACE');
  });
});
