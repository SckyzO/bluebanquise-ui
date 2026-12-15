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
 * Gives the focus back to `element`, what had it before a dialog or the palette opened. When it
 * is gone (its row went away, the palette was its opener) the focus goes to the page heading
 * instead of falling to the page.
 */
export function restoreFocus(element: Element | null) {
  if (element instanceof HTMLElement && element.isConnected && element !== document.body) {
    // Cosmos's dialog has just given it the focus, and a disabled button keeps it in jsdom.
    if (element.matches(':disabled')) return focusPageHeading();
    element.focus();
    // A disabled, hidden or inert element takes no focus (an acknowledged host's Acknowledge).
    if (document.activeElement === element) return;
  }
  focusPageHeading();
}
