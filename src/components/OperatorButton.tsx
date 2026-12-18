// A button only an operator can press (spec §12): for a viewer it stays in place, disabled, and
// says why in a tooltip.
import { Button, Tooltip, type ButtonProps } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { useRole } from '../app/role';
import { OPERATOR_NEEDED } from './actions/guards';

/**
 * `why`, when given, disables it for an operator too, and says it the same way: "Check a node to
 * act on it.". `tooltip` is what it says while it can be pressed.
 */
export function OperatorButton({
  why = null,
  tooltip,
  ...props
}: ButtonProps & { why?: string | null; tooltip?: ReactNode }) {
  const { canAct } = useRole();
  const refused = canAct ? why : OPERATOR_NEEDED;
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
