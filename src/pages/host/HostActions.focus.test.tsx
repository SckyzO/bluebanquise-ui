import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleContext } from '../../app/role';
import type { HostDetail } from '../../data/model';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { HostActions } from './HostActions';

// Not in HostActions.test.tsx: that file replaces ReasonDialog, and this one needs the real one.
describe('HostActions focus', () => {
  it('focuses the Reason field, and gives the focus back to the button on Cancel', () => {
    const source = createSimulatorSource();
    const detail = source.hostDetail('c001') as HostDetail;
    render(
      <DataSourceProvider source={source}>
        <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
          <HostActions detail={detail} />
        </RoleContext>
      </DataSourceProvider>
    );
    const start = screen.getByRole('button', { name: 'Start maintenance' });
    act(() => start.focus());
    fireEvent.click(start);
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(start).toHaveFocus();
  });
});
