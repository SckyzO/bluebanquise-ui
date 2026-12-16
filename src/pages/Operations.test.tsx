import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Operations } from './Operations';

function renderPage(role: Role) {
  render(
    <DataSourceProvider source={createSimulatorSource()}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter>
          <Operations />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

describe('Operations', () => {
  it('shows the title, the line with the role, and the Demo badge with its tooltip', async () => {
    renderPage('operator');
    expect(screen.getByRole('heading', { level: 1, name: /Operations/ })).toBeInTheDocument();
    expect(screen.getByText(/, 488 hosts\. You are jdoe \(operator\)\.$/)).toBeInTheDocument();
    const badge = screen.getByText('Demo').closest('[tabindex]') as HTMLElement;
    fireEvent.focus(badge);
    expect(
      await screen.findByText(
        'Kept in this tab until reload. BBUI keeps claims, notes, the journal and the plans in its own database in phase 2, shared by the team.'
      )
    ).toBeInTheDocument();
  });

  it('Add a note is disabled for a viewer, with "Operator role needed."', async () => {
    renderPage('viewer');
    const button = screen.getByRole('button', { name: 'Add a note' });
    expect(button).toBeDisabled();
    fireEvent.focus(button.parentElement as HTMLElement);
    expect(await screen.findByText('Operator role needed.')).toBeInTheDocument();
  });

  it('opens the note dialog for an operator', () => {
    renderPage('operator');
    fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Nodes')).toBeInTheDocument();
  });

  it('closes the note dialog on a role change, writes nothing, and stays closed when the role comes back', () => {
    const addNote = vi.fn(() => 'n-1');
    const real = createSimulatorSource();
    const source = { ...real, store: { ...real.store, addNote } } as DataSource;
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={{ role, setRole: set, canAct: role !== 'viewer' }}>
            <MemoryRouter>
              <Operations />
              <button onClick={() => set('viewer')}>Be a viewer</button>
              <button onClick={() => set('operator')}>Be an operator</button>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    fireEvent.change(screen.getByLabelText('Nodes'), { target: { value: 'c001' } });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'hello' } });
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(addNote).not.toHaveBeenCalled();
  });
});
