import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { inWidget, isTyping } from './keys';
import { PAGES } from './pages';
import { usePreferences } from './preferencesContext';
import { useRole } from './role';

/** How long `g` waits for the key of the page. */
const GO_WINDOW_MS = 1500;

// A closed Cosmos drawer stays in the DOM, inert and hidden: it does not count.
// A closed Cosmos drawer stays in the DOM, inert and hidden: it does not count.
const MODAL = '[role="dialog"][aria-modal="true"]:not([inert]):not([aria-hidden="true"])';

/** Page shortcuts: `g`, then the key. Operator-only pages follow `PAGES`, as the palette does. */
const GO: { key: string; to: string }[] = [
  { key: 'o', to: '/' },
  { key: 'a', to: '/alerts' },
  { key: 'h', to: '/hosts' },
  { key: 's', to: '/slurm' },
  { key: 'l', to: '/logs' },
];

/** Every shortcut the app has, for the help dialog and the Keyboard settings. */
export const SHORTCUT_GROUPS: {
  title: string;
  items: { keys: string[]; label: string; operator?: true }[];
}[] = [
  {
    title: 'Anywhere',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open the command palette' },
      { keys: ['?'], label: 'Show the keyboard shortcuts' },
      { keys: ['/'], label: 'Filter this page' },
    ],
  },
  {
    title: 'Go to a page',
    items: GO.map(({ key, to }) => {
      const page = PAGES.find((p) => p.to === to);
      return {
        keys: ['g', key],
        label: page?.label ?? to,
        ...(page?.operatorOnly ? { operator: true as const } : {}),
      };
    }),
  },
  {
    title: 'Alert list',
    items: [
      { keys: ['j', 'k'], label: 'Next or previous alert' },
      { keys: ['Enter'], label: 'Open the focused alert' },
      { keys: ['s'], label: 'Silence the focused alert for 2 h', operator: true },
      { keys: ['Shift', 'S'], label: 'Silence its host for 2 h', operator: true },
      { keys: ['x'], label: 'Fold or unfold its group' },
    ],
  },
];

type Options = {
  /** Match Shift + the letter. Without it, a letter matches only without Shift. */
  shift?: boolean;
  enabled?: boolean;
  /** Fire even when the key lands on a widget that owns the keys (tabs, menus, lists…). */
  allowInWidget?: boolean;
};

/**
 * One document listener behind every shortcut. It stays silent while the single-key switch is off,
 * while the user types, with Ctrl, Meta or Alt held, for an event already handled, and while a
 * modal dialog is open (the focus trap is theirs, not the page behind it).
 */
function useGuardedKeys(
  onKey: (e: KeyboardEvent) => void,
  { enabled = true, allowInWidget = false }: Pick<Options, 'enabled' | 'allowInWidget'>
): void {
  const { single } = usePreferences().preferences.keyboard;
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  const active = single && enabled;
  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (!allowInWidget && inWidget(e.target)) return;
      if (document.querySelector(MODAL) !== null) return;
      latest.current(e);
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [active, allowInWidget]);
}

/** `handler` runs on `key`, under the guards of `useGuardedKeys`. */
export function useShortcut(
  key: string,
  handler: (e: KeyboardEvent) => void,
  { shift = false, enabled, allowInWidget }: Options = {}
): void {
  const isLetter = key.length === 1 && key.toLowerCase() !== key.toUpperCase();
  useGuardedKeys(
    (e) => {
      if (e.key.toLowerCase() !== key.toLowerCase()) return;
      // Shift is part of a symbol like `?`, and a choice for a letter.
      if (isLetter && e.shiftKey !== shift) return;
      handler(e);
    },
    { enabled, allowInWidget }
  );
}

/** The input a filter marker stands for: the marked input, or the first one inside the marked wrapper. */
export function filterInput(): HTMLElement | null {
  const marked = document.querySelector<HTMLElement>('[data-shortcut-filter]');
  if (marked === null) return null;
  return marked instanceof HTMLInputElement ? marked : marked.querySelector('input');
}

/** The shortcuts of every page: `?`, `/` and `g` then a page key. Mounted once, in the Shell. */
export function useGlobalShortcuts(openHelp: () => void): void {
  const navigate = useNavigate();
  const { canAct } = useRole();
  const goAt = useRef<number | null>(null);

  useShortcut('?', openHelp);
  useShortcut('/', (e) => {
    const input = filterInput();
    if (input === null) return;
    // Without this the slash would be typed into the field it just focused.
    e.preventDefault();
    input.focus();
  });
  const go = useCallback(
    (e: KeyboardEvent) => {
      if (e.shiftKey) return;
      if (e.key === 'g') {
        goAt.current = Date.now();
        return;
      }
      const waiting = goAt.current !== null && Date.now() - goAt.current <= GO_WINDOW_MS;
      goAt.current = null;
      const target = GO.find(({ key }) => key === e.key);
      if (!waiting || target === undefined) return;
      const page = PAGES.find((p) => p.to === target.to);
      if (page === undefined || (page.operatorOnly && !canAct)) return;
      void navigate(target.to);
    },
    [canAct, navigate]
  );
  useGuardedKeys(go, {});
}
