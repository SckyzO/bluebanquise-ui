import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleContext } from '../../app/role';
import type { HostDetail } from '../../data/model';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { HostActions } from './HostActions';

// Not in HostActions.test.tsx: that file replaces ReasonDialog, and these need the real one.
function renderActions(name: string) {
  const source = createSimulatorSource();
  const detail = source.hostDetail(name) as HostDetail;
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
        <HostActions detail={detail} />
      </RoleContext>
    </DataSourceProvider>
  );
}

describe('HostActions', () => {
  it('says why Acknowledge is disabled in text the button points at, not in a title', () => {
    renderActions('c001');
    const ack = screen.getByRole('button', { name: 'Acknowledge' });
    expect(ack).toBeDisabled();
    expect(ack).toHaveAccessibleDescription('Nothing to acknowledge');
    expect(screen.getByText('Nothing to acknowledge')).toBeVisible();
    expect(ack).not.toHaveAttribute('title');
  });

  it('says nothing when there is an error to acknowledge', () => {
    renderActions('c017');
    const ack = screen.getByRole('button', { name: 'Acknowledge' });
    expect(ack).toBeEnabled();
    expect(screen.queryByText('Nothing to acknowledge')).toBeNull();
  });

  it('focuses the Reason field, and gives the focus back to the button on Cancel', () => {
    renderActions('c001');
    const start = screen.getByRole('button', { name: 'Start maintenance' });
    act(() => start.focus());
    fireEvent.click(start);
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(start).toHaveFocus();
  });
});
