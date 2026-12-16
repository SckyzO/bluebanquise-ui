import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider } from '../data/source';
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
});
