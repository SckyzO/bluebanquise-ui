// The frame of the two drawers of the Overview, "Widgets" and "Display". Each choice applies at once.
import { Button, Drawer } from '@sckyzo/cosmos-react';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { useWindow } from '../../components/table/widths';
import type { useOverviewChoices } from './overviewChoices';

/** `returnFocus`: the button that opens it, which is another one once the window is that of a phone. */
export interface DrawerProps {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

/** What a drawer tells a screen reader, and its title, where the focus goes for want of a button. */
export function useDrawerVoice() {
  const heading = useRef<HTMLHeadingElement>(null);
  // Numbered, so that a screen reader hears the same words again.
  const [said, setSaid] = useState({ words: '', n: 0 });
  const say = (words: string) => setSaid(({ n }) => ({ words, n: n + 1 }));
  return { heading, said, say };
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
  width: string;
  voice: ReturnType<typeof useDrawerVoice>;
  /** The button that gives the choices back to the site. */
  reset: string;
  of: ReturnType<typeof useOverviewChoices>['ofLook'];
  /** The columns have their own padding, and scroll apart. */
  hasColumns?: boolean;
  children: ReactNode;
}) {
  const { phone } = useWindow();
  return (
    <Drawer
      open
      onClose={onClose}
      // The page behind stays in use, to see what changes. A phone has no room for both.
      withBackdrop={phone}
      width={phone ? 'w-full' : width}
      initialFocus="title"
      returnFocus={returnFocus}
    >
      <Drawer.Header titleRef={heading} title={title} description={description} />
      <Drawer.Body className={hasColumns ? 'overflow-hidden! p-0!' : undefined}>
        <p role="status" className="sr-only">
          <span key={said.n}>{said.words}</span>
        </p>
        {children}
      </Drawer.Body>
      <Drawer.Footer>
        <Button
          variant="ghost"
          size="sm"
          disabled={!isKept}
          onClick={() => {
            forget();
            say(reset);
            // It is off after its own click, which would leave the focus nowhere.
            heading.current?.focus();
          }}
        >
          {reset}
        </Button>
        <Button size="sm" onClick={onClose}>
          Done
        </Button>
      </Drawer.Footer>
    </Drawer>
  );
}
