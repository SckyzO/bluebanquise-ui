/** Focuses the page's main heading. */
export function focusPageHeading() {
  focusHeading(document.querySelector<HTMLElement>('main h1') ?? document.querySelector('h1'));
}

/** Focuses a heading, which takes `tabIndex={-1}` so that script can focus it. */
export function focusHeading(heading: HTMLElement | null | undefined) {
  if (heading == null) return;
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  heading.focus();
}

/**
 * The last resort once a dialog has given the focus back: when nothing has it, the page heading
 * takes it rather than `<body>`. A disabled element counts as nothing. Cosmos gives the focus back
 * before the rest of the update lands, so an opener the confirmed action disables (an acknowledged
 * host's Acknowledge) has it at that point; the browser drops it a frame later, and jsdom never.
 */
export function focusIfLost(): void {
  const active = document.activeElement;
  if (active === null || active === document.body || active.matches(':disabled')) {
    focusPageHeading();
  }
}
