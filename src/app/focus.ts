/** Focuses the page's main heading, which takes `tabIndex={-1}` so that script can focus it. */
export function focusPageHeading() {
  const heading = document.querySelector<HTMLElement>('main h1') ?? document.querySelector('h1');
  if (heading === null) return;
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
    element.focus();
  } else {
    focusPageHeading();
  }
}
