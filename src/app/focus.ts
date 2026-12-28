/** The page's main heading. */
export function pageHeading(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main h1') ?? document.querySelector('h1');
}

/** Focuses the page's main heading. */
export function focusPageHeading() {
  focusHeading(pageHeading());
}

/** `heading`, with the `tabIndex={-1}` it takes so that script can focus it. */
export function focusableHeading(heading: HTMLElement | null | undefined): HTMLElement | null {
  if (heading == null) return null;
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  return heading;
}

/** Focuses a heading: see `focusableHeading`. */
export function focusHeading(heading: HTMLElement | null | undefined) {
  focusableHeading(heading)?.focus();
}

/**
 * The last resort once a dialog has given the focus back: when nothing has it, the page heading
 * takes it rather than `<body>`. An element that can no longer take the focus counts as nothing;
 * the browser drops it from there a frame later, and jsdom never:
 * - a disabled one: Cosmos gives the focus back before the rest of the update lands, so an opener
 *   the confirmed action disables (an acknowledged host's Acknowledge) has it at that point;
 * - one in an `inert` subtree: a dialog that had nothing to give the focus back to keeps it while
 *   it plays its exit.
 */
export function focusIfLost(): void {
  if (focusIsLost()) focusPageHeading();
}

/** Whether nothing that can take a key press has the focus: see `focusIfLost`. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return (
    active === null ||
    active === document.body ||
    active.matches(':disabled') ||
    active.closest('[inert]') !== null
  );
}
