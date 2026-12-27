// The cells the tables share: nothing to say, a text cut on its line, a duration.
import { formatDuration } from '../../data/age';

/** A dash, which a screen reader reads as a word. */
export function Nothing({ word }: { word: string }) {
  return (
    <span className="text-(--color-text-muted)">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{word}</span>
    </span>
  );
}

/** A text on one line, cut where its column ends: hovered, it reads whole. */
export function Cut({ text }: { text: string }) {
  return (
    <span className="block truncate" title={text}>
      {text}
    </span>
  );
}

/** "41 min", "2 h 12"; the dash when nobody knows it. */
export function Duration({ ms }: { ms: number | null }) {
  return ms === null ? <Nothing word="unknown" /> : <>{formatDuration(ms)}</>;
}
