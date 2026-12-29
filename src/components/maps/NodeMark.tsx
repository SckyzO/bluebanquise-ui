import { StateMark } from '../StateMark';
import type { Mark } from './TileFace';

/** The mark of a node's tile, with the red dot of an error that its state hides. */
export function NodeMark({ look, dot }: { look: Mark; dot: boolean }) {
  return (
    <span className="relative inline-flex">
      <StateMark look={look} />
      {dot && (
        <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-red-500 forced-color-adjust-none" />
      )}
    </span>
  );
}
