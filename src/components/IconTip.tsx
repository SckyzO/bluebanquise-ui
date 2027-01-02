import { Tooltip } from '@sckyzo/cosmos-react';
import { useRef, useState, type ReactNode } from 'react';

/**
 * The tooltip of an icon alone, which repeats its name. It opens under a mouse, or for the keyboard.
 * Cosmos's also opens at a tap, and on a button that gets the focus once another is pressed: it
 * would then stay over the page, and take the first Escape.
 */
export function IconTip({ content, children }: { content: string; children: ReactNode }) {
  // An object, so that a refusal draws the tooltip again: it would take itself for open.
  const [tip, setTip] = useState({ open: false });
  const hovered = useRef(false);
  const trigger = useRef<HTMLSpanElement>(null);
  const isWanted = () =>
    hovered.current || trigger.current?.querySelector(':focus-visible') != null;
  return (
    <Tooltip
      content={content}
      describeTrigger={false}
      open={tip.open}
      onOpenChange={(open) => setTip({ open: open && isWanted() })}
    >
      <span
        ref={trigger}
        className="contents"
        onPointerEnter={(e) => {
          hovered.current = e.pointerType !== 'touch';
        }}
        onPointerLeave={() => {
          hovered.current = false;
        }}
      >
        {children}
      </span>
    </Tooltip>
  );
}
