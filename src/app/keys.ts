/** True when the key goes to a field the user is typing in. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

const selector = (roles: string[]) => roles.map((role) => `[role="${role}"]`).join(',');

// Widgets that own the arrow keys: a key on one of them is theirs, not the Director's.
const COMPOSITE = selector([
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
]);

// Widgets that also take letters (type-ahead): a letter on one of them is theirs, so the
// page keys (`?`, `/`, `g`) stay out. Tabs, radios, switches and sliders do not use letters.
const TYPEAHEAD = selector([
  'listbox',
  'option',
  'menu',
  'menuitem',
  'combobox',
  'grid',
  'tree',
  'treegrid',
]);

const within = (target: EventTarget | null, roles: string) =>
  target instanceof Element && target.closest(roles) !== null;

export const inWidget = (target: EventTarget | null) => within(target, COMPOSITE);
export const inTypeahead = (target: EventTarget | null) => within(target, TYPEAHEAD);
