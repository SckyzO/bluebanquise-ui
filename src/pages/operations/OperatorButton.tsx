// A button only an operator can press (spec §12): for a viewer it stays in place, disabled, and
// says why in a tooltip.
import { Button, Tooltip, type ButtonProps } from '@sckyzo/cosmos-react';
import { useRole } from '../../app/role';
import { OPERATOR_NEEDED } from '../../components/actions/guards';

export function OperatorButton(props: ButtonProps) {
  const { canAct } = useRole();
  if (canAct) return <Button {...props} />;
  return (
    <Tooltip content={OPERATOR_NEEDED}>
      {/* A disabled button takes no focus: its wrapper does, so the tooltip can be reached. */}
      <span tabIndex={0}>
        <Button {...props} disabled />
      </span>
    </Tooltip>
  );
}
