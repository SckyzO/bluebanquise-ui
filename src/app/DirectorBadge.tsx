import { Badge, Tooltip } from '@sckyzo/cosmos-react';
import { useRef, useState, type Ref } from 'react';

/**
 * Says that the cluster is simulated, and shows or hides the Director. As high as a finger needs on
 * a phone, which the top bar has room for.
 */
export function DirectorBadge({
  ref,
  shown,
  onToggle,
}: {
  ref: Ref<HTMLButtonElement>;
  shown: boolean;
  onToggle: () => void;
}) {
  // A tap also sends the hover and the focus that open the tooltip, before its click: it would stay
  // over the page, with a shortcut that a phone has no use for.
  const [tip, setTip] = useState(false);
  const tapping = useRef(false);
  return (
    <Tooltip
      open={tip}
      onOpenChange={(open) => setTip(open && !tapping.current)}
      position="bottom"
      content={shown ? 'Hide the Director' : 'Show the Director'}
      shortcut={['Shift', 'D']}
    >
      <button
        ref={ref}
        type="button"
        aria-expanded={shown}
        onPointerDown={(e) => {
          tapping.current = e.pointerType === 'touch';
        }}
        onPointerCancel={() => {
          tapping.current = false;
        }}
        onClick={() => {
          tapping.current = false;
          onToggle();
        }}
        className="group focus-visible:focus-indicator flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg"
      >
        <Badge
          intent="warning"
          appearance="outline"
          className="group-hover:bg-warning-50 dark:group-hover:bg-warning-500/10"
        >
          {/* Under 1104 px the whole of it leaves the search no room for its text. */}
          <span className="min-[69rem]:hidden">Demo </span>
          <span className="max-[69rem]:sr-only">Simulated cluster</span>
        </Badge>
      </button>
    </Tooltip>
  );
}
