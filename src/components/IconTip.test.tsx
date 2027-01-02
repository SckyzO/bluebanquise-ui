import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { IconTip } from './IconTip';

const shown = () => screen.queryByRole('tooltip');

function draw() {
  render(
    <IconTip content="Collapse">
      <button aria-label="Collapse" />
    </IconTip>
  );
  return screen.getByRole('button', { name: 'Collapse' });
}

/** What a browser sends when `pointerType` comes over: its own event, then that of a mouse. */
const over = (el: HTMLElement, pointerType: 'mouse' | 'touch') => {
  fireEvent.pointerEnter(el, { pointerType });
  if (pointerType === 'touch') fireEvent.pointerLeave(el, { pointerType });
  fireEvent.mouseEnter(el);
};

it('opens under a mouse, and does not say the name twice', () => {
  const button = draw();
  over(button, 'mouse');
  expect(shown()).toHaveTextContent('Collapse');
  expect(button).not.toHaveAccessibleDescription();
});

it('opens for the keyboard', () => {
  const button = draw();
  fireEvent.keyDown(document.body, { key: 'Tab' });
  act(() => button.focus());
  expect(shown()).toBeInTheDocument();
});

it('stays closed at a tap, then opens under a mouse', () => {
  const button = draw();
  over(button, 'touch');
  expect(shown()).toBeNull();
  over(button, 'mouse');
  expect(shown()).toBeInTheDocument();
});
