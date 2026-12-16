import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleContext } from '../../app/role';
import type { HostDetail } from '../../data/model';
import { DataSourceProvider, useHostDetail } from '../../data/source';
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

// The detail follows the source, as on the page: an acknowledge clears the latch at once.
function Live({ name }: { name: string }) {
  const detail = useHostDetail(name) as HostDetail;
  return (
    <>
      <h1>Host {name}</h1>
      <HostActions detail={detail} />
    </>
  );
}

describe('HostActions', () => {
  it('moves the focus to the page heading once Acknowledge has disabled itself', () => {
    render(
      <DataSourceProvider source={createSimulatorSource()}>
        <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
          <Live name="c017" />
        </RoleContext>
      </DataSourceProvider>
    );
    const ack = screen.getByRole('button', { name: 'Acknowledge error…' });
    act(() => ack.focus());
    fireEvent.click(ack);
    fireEvent.change(screen.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'fixed' },
    });
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Acknowledge error' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Acknowledge error…' })).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Host c017' })).toHaveFocus();
  });

  it('calls the field a note, not a reason, when the Add note dialog rejects a long one', () => {
    renderActions('c001');
    fireEvent.click(screen.getByRole('button', { name: 'Add note…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Note/ }), {
      target: { value: 'x'.repeat(1001) },
    });
    expect(within(dialog).queryByText(/reason/i)).toBeNull();
    expect(within(dialog).getByText(/this note has 1001/)).toBeInTheDocument();
  });

  it('says why Acknowledge is disabled in text the button points at, not in a title', () => {
    renderActions('c001');
    const ack = screen.getByRole('button', { name: 'Acknowledge error…' });
    expect(ack).toBeDisabled();
    expect(ack).toHaveAccessibleDescription('Nothing to acknowledge');
    expect(screen.getByText('Nothing to acknowledge')).toBeVisible();
    expect(ack).not.toHaveAttribute('title');
  });

  it('says nothing when there is an error to acknowledge', () => {
    renderActions('c017');
    const ack = screen.getByRole('button', { name: 'Acknowledge error…' });
    expect(ack).toBeEnabled();
    expect(screen.queryByText('Nothing to acknowledge')).toBeNull();
  });

  it('gives the focus back to the Power trigger when the power reset it asked for is cancelled', () => {
    renderActions('c001');
    const power = screen.getByRole('button', { name: 'Power' });
    act(() => power.focus());
    fireEvent.click(power);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Power reset…' }));
    const alert = screen.getByRole('alertdialog');
    expect(alert).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(within(alert).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(power).toHaveFocus();
  });

  it('focuses the Reason field, and gives the focus back to the button on Cancel', () => {
    renderActions('c001');
    const start = screen.getByRole('button', { name: 'Start maintenance…' });
    act(() => start.focus());
    fireEvent.click(start);
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(start).toHaveFocus();
  });
});
