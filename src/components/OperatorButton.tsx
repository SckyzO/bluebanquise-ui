// A button only an operator can press (spec §12): for a viewer it stays in place, disabled, and
// says why in a tooltip. Where the source cannot do what it asks, it is absent for every role.
import { Button, Tooltip, type ButtonProps } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { allows, useRole } from '../app/role';
import { useSource, type Need } from '../data/source';
import { OPERATOR_NEEDED } from './actions/guards';

/**
 * `needs` is what the source must do for it, null for a write to BBUI's store. `why`, when given,
 * disables it for an operator too, and says it the same way: "Check a node to act on it.".
 * `tooltip` is what it says while it can be pressed.
 */
export function OperatorButton({
  needs = null,
  why = null,
  tooltip,
  ...props
}: ButtonProps & { needs?: Need | null; why?: string | null; tooltip?: ReactNode }) {
  const role = useRole();
  const { can } = useSource();
  if (needs !== null && !can[needs]) return null;
  const refused = allows(role, needs) ? why : OPERATOR_NEEDED;
  if (refused !== null) {
    return (
      <Tooltip content={refused}>
        {/* A disabled button takes no focus: its wrapper does, so the tooltip can be reached. */}
        <span tabIndex={0}>
          <Button {...props} disabled />
        </span>
      </Tooltip>
    );
  }
  if (tooltip === undefined) return <Button {...props} />;
  return (
    <Tooltip content={tooltip}>
      <Button {...props} />
    </Tooltip>
  );
}
