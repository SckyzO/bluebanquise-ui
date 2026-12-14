import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { inTypeahead, inWidget, isTyping } from './keys';
import { PAGES } from './pages';
import { usePreferences } from './preferencesContext';
import { useRole } from './role';

/** How long `g` waits for the key of the page. */
const GO_WINDOW_MS = 1500;

// A closed Cosmos drawer stays in the DOM, inert and hidden: it does not count. A confirmation
// (`Modal.Alert`) is an `alertdialog`.
const MODAL =
  ':is([role="dialog"],[role="alertdialog"])[aria-modal="true"]:not([inert]):not([aria-hidden="true"])';

/** Page shortcuts: `g`, then the key. Operator-only pages follow `PAGES`, as the palette does. */
const GO: { key: string; to: string }[] = [
  { key: 'o', to: '/' },
  { key: 'a', to: '/alerts' },
  { key: 'h', to: '/hosts' },
  { key: 's', to: '/slurm' },
  { key: 'l', to: '/logs' },
];

// The `g` sequence is shared by every shortcut: while it waits for its second key, no other
// single-key shortcut runs, and the key that completes or cancels it belongs to it alone. The
// listeners are independent, so the key is also marked, whichever one sees it first.
let goAt: number | null = null;
let consumed: KeyboardEvent | null = null;
const goPending = () => goAt !== null && Date.now() - goAt <= GO_WINDOW_MS;
const takenByGo = (e: KeyboardEvent) => e === consumed || goPending();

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

type Options = {
  /** Match Shift + the letter. Without it, a letter matches only without Shift. */
  shift?: boolean;
  enabled?: boolean;
  /**
   * The widgets that keep the key: `composite` (tabs, radios, switches, lists, menus…, the
   * default) or only `typeahead` ones (lists, menus, grids, trees), for the keys of the page.
   */
  widgets?: 'composite' | 'typeahead';
  /** Also run on the repeats of a held key. Off by default: a held `s` must not silence twice. */
  repeat?: boolean;
};

/**
 * One document listener behind every shortcut. It stays silent while the single-key switch is off,
 * while the user types, with Ctrl, Meta or Alt held, for an event already handled, for a held
 * key's repeats, and while a modal dialog is open (the focus trap is theirs, not the page behind
 * it).
 */
function useGuardedKeys(
  onKey: (e: KeyboardEvent) => void,
  { enabled = true, widgets = 'composite', repeat = false }: Omit<Options, 'shift'>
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
      if (e.repeat && !repeat) return;
      if (widgets === 'composite' ? inWidget(e.target) : inTypeahead(e.target)) return;
      if (document.querySelector(MODAL) !== null) return;
      latest.current(e);
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [active, widgets, repeat]);
}

/** `handler` runs on `key`, under the guards of `useGuardedKeys`. */
export function useShortcut(
  key: string,
  handler: (e: KeyboardEvent) => void,
  { shift = false, ...guards }: Options = {}
): void {
  const isLetter = key.length === 1 && key.toLowerCase() !== key.toUpperCase();
  useGuardedKeys((e) => {
    if (takenByGo(e)) return;
    if (e.key.toLowerCase() !== key.toLowerCase()) return;
    // Shift is part of a symbol like `?`, and a choice for a letter.
    if (isLetter && e.shiftKey !== shift) return;
    handler(e);
  }, guards);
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

  useShortcut('?', openHelp, { widgets: 'typeahead' });
  useShortcut(
    '/',
    (e) => {
      const input = filterInput();
      if (input === null) return;
      // Without this the slash would be typed into the field it just focused.
      e.preventDefault();
      input.focus();
    },
    { widgets: 'typeahead' }
  );
  useEffect(
    () => () => {
      goAt = null;
    },
    []
  );
  const go = useCallback(
    (e: KeyboardEvent) => {
      if (goPending()) {
        // The key completes the sequence, or cancels it: either way it is consumed here.
        goAt = null;
        consumed = e;
        const typed = e.key.toLowerCase();
        const target = e.shiftKey ? undefined : GO.find(({ key }) => key === typed);
        const page = target && PAGES.find((p) => p.to === target.to);
        if (page === undefined || (page.operatorOnly && !canAct)) return;
        void navigate(target!.to);
        return;
      }
      if (e.key.toLowerCase() === 'g' && !e.shiftKey) goAt = Date.now();
    },
    [canAct, navigate]
  );
  useGuardedKeys(go, { widgets: 'typeahead' });
}
