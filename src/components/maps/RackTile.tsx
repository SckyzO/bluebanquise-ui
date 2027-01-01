import { Tooltip } from '@sckyzo/cosmos-react';
import { memo, useState } from 'react';
import type { Layer, StateKey } from '../mapLayers';
import { TipAnswer } from '../TipRows';
import { TileFace, type Mark, type Tone } from './TileFace';
import { ALL_WELL, WAITING, type StateWord } from './unitLook';

interface RackTileProps {
  name: string;
  /** All it says: its accessible name. */
  words: string;
  size: string;
  said: StateWord[];
  layer: Layer;
  /** The state of a rack with nothing to say. */
  good: StateKey;
  mark: Mark | null;
  tone: Tone;
  out: number;
  pressed: boolean | undefined;
  /** The tile that Tab reaches in its line. */
  stop: boolean;
}

// The words of `said` are in `words`: the list itself is a new one when any tile of the map changes.
const sameTile = (a: RackTileProps, b: RackTileProps) =>
  (Object.keys(b) as (keyof RackTileProps)[]).every((k) => k === 'said' || Object.is(a[k], b[k]));

/** What `words` says, a line a state, each with its mark and its color, as the tooltip of a host. */
function Tip({
  size,
  said,
  layer,
  good,
  waiting,
}: Pick<RackTileProps, 'size' | 'said' | 'layer' | 'good'> & { waiting: boolean }) {
  return (
    <>
      <span className="block font-medium">{size}</span>
      {waiting ? (
        <span className="block font-semibold">No data yet</span>
      ) : said.length === 0 ? (
        <TipAnswer layer={layer} state={good} words={[{ text: ALL_WELL[layer], state: good }]} />
      ) : (
        said.map((word) => (
          <TipAnswer key={word.state} layer={layer} state={word.state} words={[word]} />
        ))
      )}
    </>
  );
}

// A large cluster has hundreds of tiles: each is drawn again only for what it shows.
export const RackTile = memo(function RackTile({
  name,
  words,
  size,
  said,
  layer,
  good,
  mark,
  tone,
  out,
  pressed,
  stop,
}: RackTileProps) {
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  const hide = () => setOpen(false);
  return (
    <span className="relative block" onMouseEnter={show} onMouseLeave={hide}>
      <button
        type="button"
        data-unit={name}
        aria-label={words}
        aria-pressed={pressed}
        tabIndex={stop ? 0 : -1}
        className="focus-visible:focus-indicator aria-pressed:ring-brand-500 block w-full cursor-pointer rounded not-focus-visible:aria-pressed:ring-2 forced-colors:aria-pressed:outline-2 forced-colors:aria-pressed:outline-solid"
        onFocus={show}
        onBlur={hide}
      >
        <TileFace mark={mark} tone={tone} out={out} />
      </button>
      {/* Mounted only while shown, or each of the hundreds of tiles would draw a closed one for
          nothing; beside the button, so that the button stays. */}
      {open && (
        <span className="pointer-events-none absolute inset-0">
          {/* It repeats the name of the button: as its description, it would be read twice. */}
          <Tooltip
            content={
              <Tip size={size} said={said} layer={layer} good={good} waiting={mark === WAITING} />
            }
            open
            onOpenChange={setOpen}
            block
            describeTrigger={false}
          >
            <span className="block h-6" />
          </Tooltip>
        </span>
      )}
    </span>
  );
}, sameTile);
