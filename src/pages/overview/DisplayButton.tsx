import { Button } from '@sckyzo/cosmos-react';
import { SlidersHorizontal } from 'lucide-react';
import type { Ref } from 'react';

/** Opens the drawer that changes what the Overview has and how it looks. */
export const DisplayButton = ({
  isOpen,
  onClick,
  ref,
}: {
  isOpen: boolean;
  onClick: () => void;
  ref: Ref<HTMLButtonElement>;
}) => (
  <Button
    ref={ref}
    variant="secondary"
    size="sm"
    icon={SlidersHorizontal}
    className="shrink-0"
    aria-haspopup="dialog"
    aria-expanded={isOpen}
    onClick={onClick}
  >
    Display
  </Button>
);
