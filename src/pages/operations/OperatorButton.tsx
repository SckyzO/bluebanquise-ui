// A button only an operator can press (spec §12): for a viewer it stays in place, disabled, and
// says why in a tooltip.
import { Button, Tooltip, type ButtonProps } from '@sckyzo/cosmos-react';
import { useRole } from '../../app/role';

export function OperatorButton(props: ButtonProps) {
  const { canAct } = useRole();
  if (canAct) return <Button {...props} />;
  return (
    <Tooltip content="Operator role needed.">
      {/* A disabled button takes no focus: its wrapper does, so the tooltip can be reached. */}
      <span tabIndex={0}>
        <Button {...props} disabled />
      </span>
    </Tooltip>
  );
}
