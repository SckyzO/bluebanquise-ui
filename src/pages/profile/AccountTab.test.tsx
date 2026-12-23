import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { AccountTab } from './AccountTab';

const show = (role: Role, setRole: ((role: Role) => void) | null) =>
  render(
    <RoleContext value={roleValue({ user: 'akim', role }, CAN_ALL, setRole)}>
      <AccountTab />
    </RoleContext>
  );

describe('the Account tab', () => {
  it('on a live site, shows the login and the role, and where the role is set', () => {
    show('viewer', null);
    expect(screen.getByText('akim')).toBeInTheDocument();
    expect(screen.getByText('Viewer')).toBeInTheDocument();
    expect(screen.getByText("Set in the site's users file.")).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByText(/Demo/)).toBeNull();
  });

  it('in the demo, switches the role', () => {
    show('operator', () => {});
    expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'Viewer',
      'Operator',
      'Admin',
    ]);
    expect(screen.getByText(/^Set by an admin\. Demo only/)).toBeInTheDocument();
  });
});
