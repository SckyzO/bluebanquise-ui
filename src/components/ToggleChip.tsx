import { Button } from '@sckyzo/cosmos-react';
import { Check } from 'lucide-react';
import type { ElementType, ReactNode } from 'react';

/**
 * A pill that switches a filter on or off. A pressed one shows a check in place of its icon, so
 * the state is never told by color alone. `count`, after the label, says how many it stands for.
 */
export function ToggleChip({
  pressed,
  icon,
  label,
  count,
  onToggle,
}: {
  pressed: boolean;
  icon?: ElementType;
  label: string;
  count?: ReactNode;
  onToggle: () => void;
}) {
  return (
    <Button
      size="sm"
      shape="pill"
      variant={pressed ? 'soft' : 'secondary'}
      icon={pressed ? Check : icon}
      aria-pressed={pressed}
      onClick={onToggle}
    >
      {label}
      {count}
    </Button>
  );
}
