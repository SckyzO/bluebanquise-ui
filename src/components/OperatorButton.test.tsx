import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import { DataSourceProvider, type Can, type DataSource } from '../data/source';
import { OperatorButton } from './OperatorButton';

// The button reads its source's `can` and the role, nothing else.
const as = (role: Role, ui: ReactElement, can: Can = CAN_ALL) =>
  render(
    <DataSourceProvider source={{ can } as DataSource}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, can, () => undefined)}>
        {ui}
      </RoleContext>
    </DataSourceProvider>
  );

const classesOf = (name: string) => screen.getByRole('button', { name }).className;

describe('OperatorButton', () => {
  it('a refused primary button does not keep the primary look', () => {
    const operator = as('operator', <OperatorButton needs="store">Take it</OperatorButton>);
    const primary = classesOf('Take it');
    operator.unmount();
    as('viewer', <OperatorButton needs="store">Take it</OperatorButton>);
    expect(classesOf('Take it')).not.toBe(primary);
  });

  it('a refused button looks the same whatever variant it was asked for', () => {
    const asked = as('viewer', <OperatorButton needs="store">Take it</OperatorButton>);
    const primary = classesOf('Take it');
    asked.unmount();
    as(
      'viewer',
      <OperatorButton needs="store" variant="secondary">
        Take it
      </OperatorButton>
    );
    expect(classesOf('Take it')).toBe(primary);
  });

  it('a refused button stays disabled, reachable by its wrapper, and an operator `why` refuses too', () => {
    as(
      'operator',
      <OperatorButton needs="store" why="Check a node to act on it.">
        Take it
      </OperatorButton>
    );
    const button = screen.getByRole('button', { name: 'Take it' });
    expect(button).toBeDisabled();
    expect(button.parentElement).toHaveAttribute('tabindex', '0');
  });

  it('a viewer gets it disabled, with why in its tooltip', () => {
    as('viewer', <OperatorButton needs="store">Take it</OperatorButton>);
    const button = screen.getByRole('button', { name: 'Take it' });
    expect(button).toBeDisabled();
    expect(button.parentElement).toHaveAccessibleDescription('Operator role needed.');
  });

  it.each<Role>(['viewer', 'operator', 'admin'])(
    'draws nothing for a %s when the source cannot do what it needs',
    (role) => {
      const can = { ...CAN_ALL, store: false };
      const { container, unmount } = as(
        role,
        <OperatorButton needs="store">Take it</OperatorButton>,
        can
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
      as(role, <OperatorButton needs="actions">Probe now</OperatorButton>, can);
      expect(screen.getByRole('button', { name: 'Probe now' })).toBeInTheDocument();
    }
  );
});
