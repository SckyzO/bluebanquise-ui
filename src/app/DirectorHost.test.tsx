import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DirectorHost } from './DirectorHost';

afterEach(() => vi.useRealTimers());

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function show(path = '/') {
  const source = createSimulatorSource();
  const next = vi.spyOn(source.director, 'next');
  render(
    <MemoryRouter initialEntries={[path]}>
      <DirectorHost director={source.director} />
      <input aria-label="Field" />
      <Where />
    </MemoryRouter>
  );
  return { source, next };
}

const panel = () => screen.queryByRole('dialog', { name: 'Director' });
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key, ...init });

describe('the Director', () => {
  it('is hidden until Shift + D, and Shift + D hides it again', () => {
    show();
    expect(panel()).toBeNull();
    press('D', { shiftKey: true });
    expect(panel()).toBeInTheDocument();
    press('D', { shiftKey: true });
    expect(panel()).toBeNull();
  });

  it('opens at load with ?director=1', () => {
    show('/?director=1');
    expect(panel()).toBeInTheDocument();
  });

  it('does not open while the user types a D in a field', () => {
    show();
    press('D', { shiftKey: true }, screen.getByLabelText('Field'));
    expect(panel()).toBeNull();
  });

  it('runs the next step on the arrow and Page Down, but not while typing in a field', () => {
    const { source, next } = show('/?director=1');
    press('ArrowRight');
    expect(next).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('ArrowRight', {}, screen.getByLabelText('Field'));
    press('PageDown', {}, screen.getByLabelText('Field'));
    expect(next).not.toHaveBeenCalled();
    press('ArrowRight');
    press('PageDown');
    expect(next).toHaveBeenCalledTimes(2);
    expect(source.director.getState().step).toBe(1);
  });

  it('follows the view of each step, until Follow is off', () => {
    show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('PageDown');
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent('/alerts');
    fireEvent.click(screen.getByRole('switch', { name: /Follow/ }));
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent('/alerts');
  });
});
