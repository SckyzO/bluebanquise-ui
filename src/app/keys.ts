/** True when the key goes to a field the user is typing in. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

// Widgets that own the arrow keys: a key on one of them is theirs, not the Director's.
const COMPOSITE = [
  'tab',
  'tablist',
  'radio',
  'radiogroup',
  'menu',
  'menuitem',
  'listbox',
  'option',
  'slider',
  'switch',
  'combobox',
  'grid',
]
  .map((role) => `[role="${role}"]`)
  .join(',');

export const inWidget = (target: EventTarget | null) =>
  target instanceof Element && target.closest(COMPOSITE) !== null;
