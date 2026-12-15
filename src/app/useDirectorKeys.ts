import { useShortcut } from '@sckyzo/cosmos-react';
import type { Director } from '../sim/director';
import { useDirectorState } from './directorContext';

/**
 * The presenter's keys: Shift + D shows or hides the card, → and Page Down run the next step of
 * the scenario chosen, the card shown or not (a remote clicker works with it hidden). Cosmos keeps
 * them out of a field, of a widget that uses the arrows (tabs, radios, menus, sliders…) and of a
 * key already handled (the cells of the cluster map), and under a modal dialog. They do not
 * depend on the single-key switch, as the presenter has no other way in.
 */
export function useDirectorKeys(director: Director, toggle: () => void): void {
  const hasScenario = useDirectorState(director).scenario !== null;
  const next = () => director.next();
  useShortcut('shift+d', toggle);
  useShortcut('arrowright', next, { enabled: hasScenario });
  useShortcut('pagedown', next, { enabled: hasScenario });
}
