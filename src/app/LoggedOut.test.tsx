import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { LoggedOut } from './LoggedOut';

const LINE = 'Your last change may not have been saved. Check it after you log in again.';

it.each([
  ['confirmed', true, 'You are logged out'],
  ['not confirmed', false, 'Log out was not confirmed'],
])('says after a Log out %s that a change may not be saved, only then', (_, confirmed, title) => {
  const page = (saved: boolean) => (
    <LoggedOut confirmed={confirmed} saved={saved} onLeave={() => {}} />
  );
  const { rerender } = render(page(true));
  const heading = screen.getByRole('heading', { name: title });
  expect(screen.queryByText(LINE)).toBeNull();
  rerender(page(false));
  // Read after the heading, which has the focus, and before the button.
  expect(heading).toHaveFocus();
  const line = screen.getByText(LINE);
  const { DOCUMENT_POSITION_FOLLOWING: AFTER } = Node;
  expect(heading.compareDocumentPosition(line) & AFTER).toBe(AFTER);
  expect(line.compareDocumentPosition(screen.getByRole('button')) & AFTER).toBe(AFTER);
});
