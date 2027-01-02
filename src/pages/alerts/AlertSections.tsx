// The frame of the list of alerts, whatever groups them: groups that fold, and the keys and the focus
// that go from one row to the next.
import { EmptyState, useShortcut } from '@sckyzo/cosmos-react';
import { BellOff, ChevronRight } from 'lucide-react';
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { focusHeading, focusIsLost } from '../../app/focus';
import { usePreferences } from '../../app/preferencesContext';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import type { Alert } from '../../data/model';
import type { SilenceHandlers } from './AlertRows';
import { OPEN_MAX } from './groupLines';
import { fpOf, ROW, rowsIn } from './rowsIn';

export interface Section {
  /** One per group, and safe to read for every role: it is in the page. */
  key: string;
  alerts: Alert[];
  /** What its button says, after the chevron. */
  header: ReactNode;
  /** Beside the button, on its line, for what holds a link. A click between two links folds too. */
  aside?: ReactNode;
  /** Its rows, drawn while it is open. */
  rows: () => ReactNode;
}

export interface SectionsHandle {
  /**
   * Gives the focus to the row of this alert. While the row is not drawn its group takes it, unless
   * something has it already, such as the bell that the alert was opened from.
   */
  focusAlert: (fp: string) => void;
}

/** What the page gives the list, whatever groups it. */
export interface ListProps {
  ref?: Ref<SectionsHandle>;
  /** The filters: the group open by default is chosen again when they change. */
  scope: string;
  /** Why the alerts of Alertmanager are old, null when they are not. */
  refreshError: string | null;
  /** Why a filter can match nothing on this site. */
  unknown: string | null;
  /** null where the user cannot silence: the rows then have no silence button. */
  silence: SilenceHandlers | null;
}

/** The group open by default. */
interface Initial {
  /** The first one of the first list shown. */
  first: string;
  /** That one, or the one that stands in while it is gone. */
  key: string;
  /** The filters it was chosen on. */
  scope: string;
  open: boolean;
}

const headerOf = (list: HTMLElement | null, key: string) =>
  list?.querySelector<HTMLElement>(`[data-group="${CSS.escape(key)}"]`);

/** The button of the group that `el` is in. */
const groupAt = (el: Element) =>
  el.closest('[data-section]')?.querySelector<HTMLElement>('[data-group]');

/**
 * The first group starts open when it is a small one, and stays the one open by default when the
 * counts reorder the groups; a choice of the user (open or folded) is kept for the group while it
 * exists.
 */
export function AlertSections({
  ref,
  sections,
  sub,
  scope,
  notice,
  refreshError,
  unknown,
  silence,
}: ListProps & {
  sections: Section[];
  sub: string;
  /** Above the groups. */
  notice?: ReactNode;
}) {
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const list = useRef<HTMLDivElement>(null);
  // The group open by default is the first one of the first list shown, by its key: the counts that
  // sort the groups change as alerts are silenced, and the group must not fold under the user, nor
  // when it grows. While that group is gone (a filter drops it), the first one stands in.
  const [initial, setInitial] = useState<Initial | null>(null);
  const isSmall = (s: Section) => s.alerts.length <= OPEN_MAX;
  const first = sections.find((s) => s.key === initial?.first) ?? sections[0];
  const shown = sections.find((s) => s.key === initial?.key);
  const isStale =
    initial?.scope !== scope ||
    shown === undefined ||
    (first?.key === initial.first && shown !== first);
  if (first !== undefined && isStale) {
    setInitial({ first: initial?.first ?? first.key, key: first.key, scope, open: isSmall(first) });
  } else if (shown !== undefined && initial?.open === false && isSmall(shown)) {
    // The storm is over: it is a group as any other.
    setInitial({ ...initial, open: true });
  }
  const isOpen = (s: Section) => chosen[s.key] ?? (s.key === initial?.key && initial.open);

  // What has the focus, a row or another button of the list, and the order the groups had: it can
  // leave the page (its group folds, a filter drops it, its rack is whole no more) or be moved by a
  // reorder, which drops the focus on <body>.
  const panel = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<{ el: HTMLElement; group: string } | null>(null);
  const lastOrder = useRef('');
  useLayoutEffect(() => {
    const order = sections.map((s) => s.key).join('\n');
    const reordered = order !== lastOrder.current;
    lastOrder.current = order;
    const last = lastFocus.current;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (last === null || !lost || !(reordered || !last.el.isConnected)) return;
    const target = last.el.isConnected ? last.el : headerOf(list.current, last.group);
    if (target) {
      target.focus();
    } else {
      // Its group is gone too: the heading of the list takes the focus rather than the page.
      lastFocus.current = null;
      focusHeading(panel.current?.querySelector<HTMLElement>('h2'));
    }
  });

  // The rows drawn, in document order: a folded group has none.
  const rows = () => (list.current === null ? [] : rowsIn(list.current));
  const sectionOf = (fp: string | undefined) =>
    sections.find((s) => s.alerts.some((a) => a.fp === fp));
  useImperativeHandle(ref, () => ({
    focusAlert: (fp) => {
      const row = rows().find((r) => fpOf(r) === fp);
      if (row !== undefined) {
        row.focus();
        return;
      }
      const group = sectionOf(fp);
      if (group !== undefined && focusIsLost()) headerOf(list.current, group.key)?.focus();
    },
  }));
  // The row the focus is on or inside (the silence buttons belong to their row).
  const focusedRow = () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !list.current?.contains(active)) return null;
    return (
      active.closest<HTMLElement>(ROW) ??
      active.closest('li[data-row]')?.querySelector<HTMLElement>(ROW) ??
      null
    );
  };
  // Roving focus: from a row (or any element of the list) to the next or previous row; with the
  // focus elsewhere, to the first or the last. At the ends it stays put.
  // From an open drawer they do nothing, as the others, which need the focus in the list.
  const move = (step: 1 | -1) => {
    if (document.activeElement?.closest('[role="dialog"]')) return;
    const all = rows();
    if (all.length === 0) return;
    const anchor =
      focusedRow() ??
      (list.current?.contains(document.activeElement) ? document.activeElement : null);
    if (anchor === null) {
      (step === 1 ? all[0] : all.at(-1))?.focus();
      return;
    }
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    const after = (row: HTMLElement) => (anchor.compareDocumentPosition(row) & FOLLOWING) !== 0;
    const next =
      step === 1
        ? all.find((r) => r !== anchor && after(r))
        : [...all].reverse().find((r) => r !== anchor && !after(r));
    next?.focus();
  };
  const focusedAlert = () => {
    const row = focusedRow();
    if (row === null) return null;
    const fp = fpOf(row);
    return sectionOf(fp)?.alerts.find((a) => a.fp === fp) ?? null;
  };
  const toggle = (s: Section) => {
    const open = !isOpen(s);
    setChosen((now) => ({ ...now, [s.key]: open }));
  };
  // x: the group the focus is in, on its header or on anything under it.
  const toggleGroup = () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !list.current?.contains(active)) return;
    const header = groupAt(active);
    const section = sections.find((s) => s.key === header?.dataset.group);
    if (!header || section === undefined) return;
    toggle(section);
    // What had the focus goes away with its group: the focus goes to the group's header.
    if (isOpen(section)) header.focus();
  };
  const { single } = usePreferences().preferences.keyboard;
  useShortcut('j', () => move(1), { enabled: single, repeat: true });
  useShortcut('k', () => move(-1), { enabled: single, repeat: true });
  useShortcut('x', toggleGroup, { enabled: single });
  useShortcut(
    's',
    () => {
      const alert = focusedAlert();
      if (alert !== null && alert.state !== 'silenced') silence?.alert(alert);
    },
    { enabled: single && silence !== null }
  );
  useShortcut(
    'shift+s',
    () => {
      const host = focusedAlert()?.host;
      if (host != null) silence?.host(host);
    },
    { enabled: single && silence !== null }
  );
  const button = (s: Section, open: boolean, look: string) => (
    <button
      type="button"
      aria-expanded={open}
      data-group={s.key}
      onClick={() => toggle(s)}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-start ${look}`}
    >
      <ChevronRight
        aria-hidden
        className={`size-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
      />
      {s.header}
    </button>
  );
  return (
    <div ref={panel}>
      <Panel title="Alerts" sub={sub} flush>
        <RefreshError error={refreshError} className="px-4 py-2" />
        {notice}
        {sections.length === 0 ? (
          <EmptyState
            compact
            icon={BellOff}
            title="No alert matches"
            description={unknown ?? 'Change the filters above.'}
          />
        ) : (
          <div
            ref={list}
            // The list was left for the page (a click on a blank part, another control): the focus
            // is not to come back. Checked once the render that may have moved the row is over,
            // which refocuses it and so keeps the list.
            onBlur={(e) => {
              const to = e.relatedTarget;
              if (to instanceof Node && e.currentTarget.contains(to)) return;
              queueMicrotask(() => {
                if (!list.current?.contains(document.activeElement)) lastFocus.current = null;
              });
            }}
            onFocus={(e) => {
              const group = groupAt(e.target)?.dataset.group;
              lastFocus.current =
                group === undefined
                  ? null
                  : { el: e.target.closest<HTMLElement>(ROW) ?? e.target, group };
            }}
          >
            <ul>
              {sections.map((s) => {
                const open = isOpen(s);
                return (
                  <li
                    key={s.key}
                    data-section=""
                    className="border-t border-(--color-border) first:border-t-0"
                  >
                    {s.aside === undefined ? (
                      button(s, open, 'w-full px-4 py-3 hover:bg-(--color-bg-elevated)')
                    ) : (
                      <div className="relative flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-(--color-bg-elevated) [&_a]:relative [&_a]:z-1">
                        {button(s, open, 'after:absolute after:inset-0')}
                        {s.aside}
                      </div>
                    )}
                    {open && s.rows()}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Panel>
    </div>
  );
}
