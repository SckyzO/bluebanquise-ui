// The first row of the Overview, as the tests read it.

/** The tiles, in their order. */
export const tiles = () => [...document.querySelectorAll<HTMLElement>('[data-tiles] > *')];

export const tile = (label: string) => tiles().find((cell) => cell.textContent.startsWith(label))!;

/** What a tile shows: without its chart, nor the words for who sees none of it. */
export function said(label: string): string {
  const copy = tile(label).cloneNode(true) as HTMLElement;
  for (const track of copy.querySelectorAll('[data-track]')) track.parentElement!.remove();
  for (const hidden of copy.querySelectorAll('.sr-only, [data-legend]')) hidden.remove();
  return copy.textContent.replaceAll('\u00a0', ' ');
}

/** The words of the chart, for who does not see it; null without one. */
export const spokenOf = (label: string) =>
  tile(label)
    .querySelector('[data-track], [data-columns], [data-marks], [data-curves]')
    ?.parentElement!.querySelector('.sr-only')
    ?.textContent.replaceAll('\u00a0', ' ') ?? null;
