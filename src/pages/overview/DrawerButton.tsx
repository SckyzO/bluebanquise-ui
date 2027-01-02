import { Button } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

/** Opens a drawer that changes what the Overview has, or how it looks. */
export const DrawerButton = ({
  icon,
  isOpen,
  onClick,
  ref,
  children,
}: {
  icon: LucideIcon;
  isOpen: boolean;
  onClick: () => void;
  ref: Ref<HTMLButtonElement>;
  children: ReactNode;
}) => (
  <Button
    ref={ref}
    variant="secondary"
    size="sm"
    icon={icon}
    className="shrink-0"
    aria-haspopup="dialog"
    aria-expanded={isOpen}
    onClick={onClick}
  >
    {children}
  </Button>
);
