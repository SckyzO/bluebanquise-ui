// The frame of the two drawers of the Overview, "Widgets" and "Display". Each choice applies at once.
import type { ReactNode, RefObject } from 'react';
import { AppDrawer } from '../../components/AppDrawer';
import type { useDrawerVoice } from './drawerVoice';
import type { useOverviewChoices } from './overviewChoices';

/** `returnFocus`: the button that opens it, which is another one once the window is that of a phone. */
export interface DrawerProps {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

export function OverviewDrawer({
  title,
  description,
  width,
  voice: { heading, said, say },
  reset,
  of: { isKept, forget },
  hasColumns = false,
  onClose,
  returnFocus,
  children,
}: DrawerProps & {
  title: string;
  description: string;
  width: 'read' | 'work';
  voice: ReturnType<typeof useDrawerVoice>;
  /** What is said once the choices are back to the site's. */
  reset: string;
  of: ReturnType<typeof useOverviewChoices>['ofLook'];
  /** The columns have their own padding, and scroll apart. */
  hasColumns?: boolean;
  children: ReactNode;
}) {
  return (
    <AppDrawer
      title={title}
      headingRef={heading}
      description={description}
      width={width}
      hasColumns={hasColumns}
      onClose={onClose}
      returnFocus={returnFocus}
      reset={{
        isOn: isKept,
        onReset: () => {
          forget();
          say(reset);
          // It is off after its own click, which would leave the focus nowhere.
          heading.current?.focus();
        },
      }}
    >
      <p role="status" className="sr-only">
        <span key={said.n}>{said.words}</span>
      </p>
      {children}
    </AppDrawer>
  );
}
