import { stateLabel, type Layer } from '../mapLayers';
import { StateMark } from '../StateMark';
import type { Mark } from './TileFace';
import { inSentence } from './unitLook';
import type { WholeTile } from './useRackLines';

/** The name of a whole rack, a button that opens it. */
export function WholeRack({
  tile,
  layer,
  look,
  onOpen,
}: {
  tile: WholeTile;
  layer: Layer;
  look: Mark;
  onOpen: (name: string) => void;
}) {
  const words = `${tile.kind === 'rack' ? 'rack ' : ''}${tile.name}, whole`;
  return (
    <button
      type="button"
      // The mark says the state to the eye: the name says it in words.
      aria-label={`${words}, ${inSentence(stateLabel(layer, tile.state))}`}
      aria-pressed={tile.pressed}
      className="focus-visible:focus-indicator aria-pressed:ring-brand-500 inline-flex cursor-pointer items-center gap-1.5 rounded-xs underline-offset-2 hover:underline not-focus-visible:aria-pressed:ring-2 forced-colors:aria-pressed:outline-2 forced-colors:aria-pressed:outline-solid"
      onClick={() => onOpen(tile.name)}
    >
      <StateMark look={look} />
      {words}
    </button>
  );
}
