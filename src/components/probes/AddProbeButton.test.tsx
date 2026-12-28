import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_NOTHING } from '../../data/fixtures/can';
import { AddProbeButton } from './AddProbeButton';

// The file of the panel is gone from the server, as after a new version of BBUI.
const GONE = vi.hoisted(() => new Error('Failed to fetch dynamically imported module'));
vi.mock('./AddProbePanel', () => {
  throw GONE;
});

const page = (role: Role) => (
  <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_NOTHING, null)}>
    <p>The page</p>
    <AddProbeButton variant="primary" />
  </RoleContext>
);
const button = () => screen.queryByRole('button', { name: 'Add a probe' });
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

it('says so when the panel cannot be loaded, and leaves the page as it was', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(page('operator'));
  fireEvent.click(button()!);
  expect(await screen.findByRole('dialog', { name: 'Add a probe' })).toHaveAccessibleDescription(
    'BBUI could not load this panel. A new version may be in place: reload the page to try again.'
  );
  // Vitest wraps what the mock throws.
  expect(logged.mock.calls).toEqual([[expect.objectContaining({ cause: GONE })]]);
  logged.mockRestore();
  expect(screen.getByText('The page')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await closed();
  expect(button()).toHaveFocus();
});

it('goes with the role, and what it opened too, for good', async () => {
  const { rerender } = render(page('operator'));
  fireEvent.click(button()!);
  await screen.findByRole('dialog');
  rerender(page('viewer'));
  await closed();
  expect(button()).toBeNull();
  rerender(page('operator'));
  expect(button()).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});
