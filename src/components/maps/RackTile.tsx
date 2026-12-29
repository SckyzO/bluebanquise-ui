import { Tooltip } from '@sckyzo/cosmos-react';
import { memo, useState } from 'react';
import { TileFace, type Mark, type Tone } from './TileFace';

// A large cluster has hundreds of tiles: each is drawn again only for what it shows.
export const RackTile = memo(function RackTile({
  name,
  words,
  mark,
  tone,
  out,
  pressed,
  stop,
}: {
  name: string;
  words: string;
  mark: Mark | null;
  tone: Tone;
  out: number;
  pressed: boolean | undefined;
  /** The tile that Tab reaches in its line. */
  stop: boolean;
}) {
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
        className="focus-visible:focus-indicator aria-pressed:ring-brand-500 block w-full cursor-pointer rounded aria-pressed:ring-2 forced-colors:aria-pressed:outline-2 forced-colors:aria-pressed:outline-solid"
        onFocus={show}
        onBlur={hide}
      >
        <TileFace mark={mark} tone={tone} out={out} />
      </button>
      {/* Cosmos keeps a closed tooltip in the page, to be read: one is there only while shown,
          beside the button so that the button stays. */}
      {open && (
        <span className="pointer-events-none absolute inset-0">
          {/* It repeats the name of the button: as its description, it would be read twice. */}
          <Tooltip content={words} open onOpenChange={setOpen} block describeTrigger={false}>
            <span className="block h-6" />
          </Tooltip>
        </span>
      )}
    </span>
  );
});
