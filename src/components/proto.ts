// PROTOTYPE ONLY: the variants drawn for the choice. Goes away with it.
const chosen = new URLSearchParams(
  typeof localStorage === 'undefined' ? '' : (localStorage.getItem('bbui.proto') ?? '')
);
export const proto = (name: 'veil' | 'widths' | 'issue') => chosen.get(name);
