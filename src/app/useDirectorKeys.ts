import { useShortcut } from '@sckyzo/cosmos-react';
import type { Director } from '../sim/director';
import { useDirectorState } from './directorContext';

/**
 * The presenter's keys: Shift + D shows or hides the card, → and Page Down run the next step of
 * the scenario chosen, ← and Page Up go back to the step before, the card shown or not (a remote
 * clicker works with it hidden). Cosmos keeps
 * them out of a field, of a widget that uses the arrows (tabs, radios, menus, sliders…) and of a
 * key already handled (the cells of the cluster map), and under a modal dialog. They do not
 * depend on the single-key switch: a remote clicker has nothing but its keys.
 */
export function useDirectorKeys(director: Director, toggle: () => void): void {
  const { scenario, step } = useDirectorState(director);
  const hasScenario = scenario !== null;
  const next = () => director.next();
  const previous = () => director.previous();
  useShortcut('shift+d', toggle);
  useShortcut('arrowright', next, { enabled: hasScenario });
  useShortcut('pagedown', next, { enabled: hasScenario });
  // Before the first step there is no step to go back to: Page Up scrolls the page.
  useShortcut('arrowleft', previous, { enabled: step >= 0 });
  useShortcut('pageup', previous, { enabled: step >= 0 });
}
