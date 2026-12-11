import { Button } from '@sckyzo/cosmos-react';
import { Check } from 'lucide-react';
import type { ElementType } from 'react';

/**
 * A pill that switches a filter on or off. A pressed one shows a check in place of its icon, so
 * the state is never told by color alone.
 */
export function ToggleChip({
  pressed,
  icon,
  label,
  onToggle,
}: {
  pressed: boolean;
  icon?: ElementType;
  label: string;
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
    </Button>
  );
}
