import { nodeGridStateClass, type NodeGridState } from '@sckyzo/cosmos-react';

// NodeGrid's own marks, in a 16 px cell: a circle is 14 (88 %), a diamond 10 (62.5 %), a dashed square 12, circle 11
// and diamond 9. Here the same proportions of the box, whatever its size.
const SOLID_SIZE = { square: 'size-full', circle: 'size-[88%]', diamond: 'size-[62.5%]' };
const DASHED_SIZE = { square: 'size-[75%]', circle: 'size-[69%]', diamond: 'size-[56%]' };
const SHAPE = {
  square: 'rounded-[3px]',
  circle: 'rounded-full',
  // Turned, the stripes and the half fill follow the corners, as NodeGrid sets them.
  diamond:
    'rotate-45 rounded-[2px] [--node-grid-hatch-angle:90deg] [--node-grid-half-angle:135deg]',
};

/**
 * One state of the node map drawn as a small mark, as NodeGrid draws it: color, fill and shape. For
 * a legend or a list that names the states. Cosmos has one, of other sizes (wiki/develop/cosmos.md).
 */
export function StateMark({
  look,
  className = 'size-3',
}: {
  look: Pick<NodeGridState, 'intent' | 'fill' | 'shape'>;
  className?: string;
}) {
  const shape = look.shape ?? 'square';
  const sizes = look.fill === 'dashed' ? DASHED_SIZE : SOLID_SIZE;
  return (
    <span aria-hidden="true" className={`inline-grid shrink-0 place-items-center ${className}`}>
      <span
        // The color is the data: forced colors leave it alone, as they leave the map's marks.
        className={`forced-color-adjust-none ${sizes[shape]} ${SHAPE[shape]} ${nodeGridStateClass(look)}`}
      />
    </span>
  );
}
