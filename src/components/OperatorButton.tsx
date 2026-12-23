// A button only an operator can press (spec §12): for a viewer it stays in place, disabled, and
// says why in a tooltip. Where the source cannot do what it asks, it is absent for every role.
import { Button, Tooltip, type ButtonProps } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { allows, useRole } from '../app/role';
import { useSource, type Can } from '../data/source';
import { OPERATOR_NEEDED } from './actions/guards';

/**
 * `needs` is what the source must do for it. `why`, when given, disables it for an operator too, and
 * says it the same way: "Check a node to act on it.". `tooltip` is what it says while it can be
 * pressed.
 */
export function OperatorButton({
  needs,
  why = null,
  tooltip,
  ...props
}: ButtonProps & { needs: keyof Can; why?: string | null; tooltip?: ReactNode }) {
  const role = useRole();
  const { can } = useSource();
  if (!can[needs]) return null;
  const refused = allows(role, needs) ? why : OPERATOR_NEEDED;
  if (refused !== null) {
    return (
      <Tooltip content={refused}>
        {/* A disabled button takes no focus: its wrapper does, so the tooltip can be reached. */}
        <span tabIndex={0}>
          {/* Cosmos greys a disabled primary button only to half its fill, which still reads as
              enabled: a refused primary one is drawn as a secondary one, as a greyed action is. */}
          <Button
            {...props}
            variant={props.variant && props.variant !== 'primary' ? props.variant : 'secondary'}
            disabled
          />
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
