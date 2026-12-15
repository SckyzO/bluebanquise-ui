import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../../app/role';
import type { HostDetail } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { HostActions } from './HostActions';

// The dialog hands its confirm handler to the test, which keeps it past a role change.
const { confirms } = vi.hoisted(() => ({ confirms: [] as ((reason: string) => void)[] }));
vi.mock('../../components/ReasonDialog', () => ({
  ReasonDialog: ({ onConfirm }: { onConfirm: (reason: string) => void }) => {
    confirms.push(onConfirm);
    return <p>dialog open</p>;
  },
}));

describe('HostActions', () => {
  it('sends nothing when a confirm made before a downgrade is invoked after it', () => {
    const real = createSimulatorSource();
    const drain = vi.fn(real.act.drain);
    const source = { ...real, act: { ...real.act, drain } } as DataSource;
    const detail = real.hostDetail('c001') as HostDetail;
    function Harness() {
      const [role, setRole] = useState<Role>('operator');
      return (
        <RoleContext value={{ role, setRole, canAct: role !== 'viewer' }}>
          <button onClick={() => setRole('viewer')}>Become viewer</button>
          <HostActions detail={detail} />
        </RoleContext>
      );
    }
    render(
      <DataSourceProvider source={source}>
        <Harness />
      </DataSourceProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Drain…' }));
    const stale = confirms.at(-1)!;
    fireEvent.click(screen.getByText('Become viewer'));
    expect(screen.queryByText('dialog open')).not.toBeInTheDocument();

    stale('disk swap');
    expect(drain).not.toHaveBeenCalled();
  });
});
