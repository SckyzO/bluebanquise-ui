// The frame that the table of the hosts scrolls in, and that gives a host's Overview the height of the
// screen, from `lg` up, where `main` scrolls and not the window. It is layout only: the page is as
// high as `main` (`data-fills-page`, app/Shell.tsx), each box down to the list hands on the height it
// is given, and the list takes what is left.

/** A box between the page and the list. */
export const HANDS_ON = 'lg:flex lg:flex-[1_0_auto] lg:flex-col';

/**
 * The list: no height of its own but a least one, or its rows would make the page scroll. On paper
 * it is as high as its rows, as Cosmos draws the table there.
 */
export const TAKES_THE_REST =
  'lg:flex lg:h-0 lg:min-h-[30rem] lg:flex-[1_0_0px] lg:flex-col print:h-auto print:flex-none';
