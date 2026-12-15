import { useShortcut } from '@sckyzo/cosmos-react';
import { useNavigate } from 'react-router';
import { PAGES } from './pages';
import { usePreferences } from './preferencesContext';
import { useRole } from './role';

/** Page shortcuts: `g`, then the key. Operator-only pages follow `PAGES`, as the palette does. */
const GO: { key: string; to: string }[] = [
  { key: 'o', to: '/' },
  { key: 'a', to: '/alerts' },
  { key: 'h', to: '/hosts' },
  { key: 's', to: '/slurm' },
  { key: 'l', to: '/logs' },
];

/** One line of the help: its keys in `HelpOverlay.Shortcut`'s syntax (`mod+k`, `['g', 'o']`). */
export type ShortcutItem = {
  keys: string | string[];
  label: string;
  operator?: true;
  /** One of the few the Keyboard settings list before "Show all". */
  short?: true;
};
export type ShortcutGroup = { title: string; items: ShortcutItem[] };

/** Every shortcut the app has, for the help and the Keyboard settings. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Anywhere',
    items: [
      { keys: 'mod+k', label: 'Open the command palette' },
      { keys: '?', label: 'Show the keyboard shortcuts', short: true },
      { keys: '/', label: 'Filter this page', short: true },
    ],
  },
  {
    title: 'Go to a page',
    items: GO.map(({ key, to }) => {
      const page = PAGES.find((p) => p.to === to);
      return {
        keys: ['g', key],
        label: `Go to ${page?.label ?? to}`,
        ...(page?.operatorOnly ? { operator: true as const } : {}),
        ...(to === '/alerts' ? { short: true as const } : {}),
      };
    }),
  },
  {
    title: 'Alert list',
    items: [
      { keys: 'j', label: 'Next alert' },
      { keys: 'k', label: 'Previous alert' },
      { keys: 'enter', label: 'Open the focused alert' },
      { keys: 's', label: 'Silence the focused alert for 2 h', operator: true },
      { keys: 'shift+s', label: 'Silence its host for 2 h', operator: true },
      { keys: 'x', label: 'Fold or unfold its group' },
    ],
  },
];

/** The presenter's keys: listed only where there is a Director to drive. */
export const PRESENTER_GROUP: ShortcutGroup = {
  title: 'Presenter',
  items: [
    { keys: 'shift+d', label: 'Show or hide the Director' },
    { keys: 'arrowright', label: 'Run the next step' },
    { keys: 'PageDown', label: 'Run the next step, as a clicker does' },
    { keys: 'esc', label: 'Close the Director card' },
  ],
};

/** The input a filter marker stands for: the marked input, or the first one inside the marked wrapper. */
export function filterInput(): HTMLElement | null {
  const marked = document.querySelector<HTMLElement>('[data-shortcut-filter]');
  if (marked === null) return null;
  return marked instanceof HTMLInputElement ? marked : marked.querySelector('input');
}

/** `g`, then the key of the page: not for an operator page when the role cannot act. */
function useGoTo(to: string): void {
  const navigate = useNavigate();
  const { canAct } = useRole();
  const { single } = usePreferences().preferences.keyboard;
  const key = GO.find((go) => go.to === to)?.key;
  const operatorOnly = PAGES.find((p) => p.to === to)?.operatorOnly === true;
  // No key, no shortcut: an empty sequence never matches.
  useShortcut(key === undefined ? [] : ['g', key], () => void navigate(to), {
    enabled: single && (!operatorOnly || canAct),
  });
}

/** The shortcuts of every page: `?`, `/` and `g` then a page key. Mounted once, in the Shell. */
export function useGlobalShortcuts(openHelp: () => void): void {
  const { single } = usePreferences().preferences.keyboard;

  useShortcut('?', openHelp, { enabled: single });
  useShortcut(
    '/',
    () => {
      // Cosmos prevents the default, so the slash is not typed into the field it focuses.
      filterInput()?.focus();
    },
    { enabled: single }
  );
  useGoTo('/');
  useGoTo('/alerts');
  useGoTo('/hosts');
  useGoTo('/slurm');
  useGoTo('/logs');
}
