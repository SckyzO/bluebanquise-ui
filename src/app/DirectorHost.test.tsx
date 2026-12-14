import { SegmentedControl } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DirectorHost } from './DirectorHost';

afterEach(() => vi.useRealTimers());

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function Layers({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('a');
  return (
    <SegmentedControl
      aria-label="Layer"
      options={[
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
      ]}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

function show(path = '/', onLayer: (value: string) => void = () => {}) {
  const source = createSimulatorSource();
  const next = vi.spyOn(source.director, 'next');
  render(
    <MemoryRouter initialEntries={[path]}>
      <DirectorHost director={source.director} />
      <input aria-label="Field" />
      <button onKeyDown={(e) => e.preventDefault()}>Cell</button>
      <Layers onChange={onLayer} />
      <Where />
    </MemoryRouter>
  );
  return { source, next };
}

const panel = () => screen.queryByRole('region', { name: 'Director' });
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

  it('leaves a key a widget handled and prevented, like an arrow on a map cell', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('ArrowRight', {}, screen.getByRole('button', { name: 'Cell' }));
    press('PageDown', {}, screen.getByRole('button', { name: 'Cell' }));
    expect(source.director.getState().step).toBe(-1);
  });

  it('keeps the keys while the card is hidden', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('D', { shiftKey: true });
    expect(panel()).toBeNull();
    press('PageDown');
    expect(source.director.getState().step).toBe(0);
  });

  it('shrinks to a pill that shows the step and runs the next one', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the Director' }));
    expect(panel()).toBeNull();
    const pill = screen.getByRole('button', { name: /Next step/ });
    expect(pill).toHaveTextContent('Step 0/5 · Next');
    fireEvent.click(pill);
    expect(source.director.getState().step).toBe(0);
    expect(screen.getByRole('button', { name: /Next step/ })).toHaveTextContent('Step 1/5 · Next');
    fireEvent.click(screen.getByRole('button', { name: 'Expand the Director' }));
    expect(panel()).toBeInTheDocument();
  });

  it('leaves the arrows to a widget that uses them', () => {
    const onLayer = vi.fn();
    const { source } = show('/?director=1', onLayer);
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    const option = screen.getByRole('radio', { name: 'Alpha' });
    option.focus();
    press('ArrowRight', {}, option);
    expect(source.director.getState().step).toBe(-1);
    expect(onLayer).toHaveBeenCalledWith('b');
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

  it('moves the focus to Reset cluster when the last step disables Next step', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: source.director.scenarios[0].title }));
    const steps = source.director.scenarios[0].steps.length;
    const nextStep = () => screen.getByRole('button', { name: /^(Start|Next step)$/ });
    for (let i = 0; i < steps - 1; i++) fireEvent.click(nextStep());
    act(() => nextStep().focus());
    fireEvent.click(nextStep());
    expect(nextStep()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset cluster' })).toHaveFocus();
  });
});
