import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { OperatorButton } from './OperatorButton';

const as = (role: Role, ui: ReactElement) =>
  render(
    <RoleContext.Provider
      value={{ user: 'jdoe', role, setRole: () => undefined, canAct: role === 'operator' }}
    >
      {ui}
    </RoleContext.Provider>
  );

const classesOf = (name: string) => screen.getByRole('button', { name }).className;

describe('OperatorButton', () => {
  it('a refused primary button does not keep the primary look', () => {
    const operator = as('operator', <OperatorButton>Take it</OperatorButton>);
    const primary = classesOf('Take it');
    operator.unmount();
    as('viewer', <OperatorButton>Take it</OperatorButton>);
    expect(classesOf('Take it')).not.toBe(primary);
  });

  it('a refused button looks the same whatever variant it was asked for', () => {
    const asked = as('viewer', <OperatorButton>Take it</OperatorButton>);
    const primary = classesOf('Take it');
    asked.unmount();
    as('viewer', <OperatorButton variant="secondary">Take it</OperatorButton>);
    expect(classesOf('Take it')).toBe(primary);
  });

  it('a refused button stays disabled, reachable by its wrapper, and an operator `why` refuses too', () => {
    as('operator', <OperatorButton why="Check a node to act on it.">Take it</OperatorButton>);
    const button = screen.getByRole('button', { name: 'Take it' });
    expect(button).toBeDisabled();
    expect(button.parentElement).toHaveAttribute('tabindex', '0');
  });
});
