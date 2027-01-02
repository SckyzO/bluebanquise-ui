// The one frame of every drawer: its width, its veil, its head, its foot, its focus and its slide.
import { Button, Drawer } from '@sckyzo/cosmos-react';
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { focusHeading, focusIfLost, focusIsLost } from '../app/focus';
import { proto } from './proto';
import { useWindow } from './table/widths';

/**
 * The widths: `read` one thing (a log line, an alert, a plan, a rack, the look of the Overview),
 * `work` on it (an issue, a probe to test, the widgets), `wide` for two columns.
 */
const WIDTHS =
  proto('widths') === 'b'
    ? { read: 'w-[32.5rem]', work: 'w-[49rem]', wide: 'w-[80rem]' }
    : { read: 'w-[28rem]', work: 'w-[45rem]', wide: 'w-[64rem]' };

interface Slot {
  isOpen: boolean;
  /** Whether a drawer is in already: the next one takes its place, and does not slide in again. */
  isIn: () => boolean;
  /** The panel on the page, null when there is none. */
  setPanel: (panel: HTMLElement | null) => void;
}

// A drawer out of any slot is simply there, as in the tests of its content.
const SlotContext = createContext<Slot>({ isOpen: true, isIn: () => false, setPanel: () => {} });

/**
 * Where a drawer comes and goes. It draws `children` with what the drawer is `of`, and once that is
 * null, with the last one until the drawer has slid out. Then nothing of it is left: a closed drawer
 * reads nothing, and its form starts again. `of` keeps its identity from one render to the next.
 */
export function DrawerSlot<T>({
  of,
  children,
}: {
  of: T | null;
  children: (value: T) => ReactNode;
}) {
  const [held, setHeld] = useState<{ value: T | null; isOpen: boolean; opening: number }>({
    value: of,
    isOpen: of !== null,
    opening: 0,
  });
  if (of === null ? held.isOpen : !held.isOpen || !Object.is(held.value, of)) {
    setHeld({
      value: of ?? held.value,
      isOpen: of !== null,
      // Opened again while it leaves: a new drawer, not the form of the one before.
      opening: of !== null && !held.isOpen ? held.opening + 1 : held.opening,
    });
  }
  const { value, isOpen, opening } = held;
  const panel = useRef<HTMLElement | null>(null);
  const slot = useMemo<Slot>(
    () => ({
      isOpen,
      isIn: () => panel.current !== null,
      setPanel: (next) => {
        panel.current = next;
      },
    }),
    [isOpen]
  );
  const isLeaving = !isOpen && value !== null;
  useLayoutEffect(() => {
    if (!isLeaving) return;
    let isStale = false;
    const empty = () => {
      if (!isStale) setHeld((now) => (now.isOpen ? now : { ...now, value: null }));
    };
    // None where nothing moves: with the motion reduced, or in a test.
    const slides = panel.current?.getAnimations?.() ?? [];
    if (slides.length === 0) empty();
    else void Promise.allSettled(slides.map((slide) => slide.finished)).then(empty);
    return () => {
      isStale = true;
    };
  }, [isLeaving]);
  if (value === null) return null;
  return (
    <SlotContext value={slot}>
      <Fragment key={opening}>{children(value)}</Fragment>
    </SlotContext>
  );
}

export function AppDrawer({
  title,
  description,
  width = 'read',
  hasForm = false,
  subject,
  headingRef,
  onClose,
  returnFocus,
  hasColumns = false,
  reset,
  actions,
  children,
}: {
  title: string;
  /** One line under the title. */
  description?: ReactNode;
  width?: keyof typeof WIDTHS;
  /** Something is filled in: the page behind is veiled. Else it stays in use. */
  hasForm?: boolean;
  /** What it shows. Another one takes its place in the open drawer, and the focus goes to the title. */
  subject?: string | number;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onClose: () => void;
  /** Takes the focus back. By default, what opened the drawer or changed its subject last. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** The columns have their own padding, and scroll apart. */
  hasColumns?: boolean;
  /** At the start of the foot: gives the choices back to the site. */
  reset?: { isOn: boolean; onReset: () => void };
  /** At the end of the foot, the main one last. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { phone } = useWindow();
  const slot = useContext(SlotContext);
  const own = useRef<HTMLHeadingElement>(null);
  const heading = headingRef ?? own;

  // Out of the window before its first picture, so that it slides in, as the veil fades in.
  const [slidesIn] = useState(() => !slot.isIn());
  const { isOpen, setPanel } = slot;
  useLayoutEffect(() => {
    const panel = heading.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    setPanel(panel);
    // In place of another drawer, under the same veil: this one's own does not fade in again.
    const veil = slidesIn ? null : panel?.previousElementSibling;
    if (veil?.matches('[data-slot="backdrop"]')) veil.getAnimations?.().forEach((a) => a.finish());
    return () => setPanel(null);
  }, [heading, setPanel, slidesIn]);

  const [first] = useState(() => document.activeElement);
  const opener = useRef(first);
  const shown = useRef(subject);
  useLayoutEffect(() => {
    if (shown.current === subject) return;
    shown.current = subject;
    const active = document.activeElement;
    const isInside = heading.current?.closest('[role="dialog"]')?.contains(active) === true;
    if (active !== document.body && !isInside) opener.current = active;
    focusHeading(heading.current);
  }, [subject, heading]);
  // What takes the focus back, looked for as the drawer closes.
  const findBack = useCallback((): HTMLElement | null => {
    if (returnFocus) return returnFocus.current;
    const from = opener.current;
    return from instanceof HTMLElement && from !== document.body && from.isConnected ? from : null;
  }, [returnFocus]);
  const back = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        return findBack();
      },
      set current(_) {},
    }),
    [findBack]
  );
  // After the drawer's own return. React may give the focus back to the drawer that leaves, which a
  // browser refuses and jsdom does not; and what opened it may be gone.
  useEffect(() => {
    if (!isOpen) return;
    return () => {
      if (focusIsLost()) findBack()?.focus();
      focusIfLost();
    };
  }, [isOpen, findBack]);

  const veil = proto('veil');
  const hasClose = proto('foot') === 'b';
  return (
    <Drawer
      open={isOpen}
      onClose={onClose}
      withBackdrop={phone || (veil === 'all' ? true : hasForm)}
      width={phone ? 'w-full' : WIDTHS[width]}
      initialFocus="title"
      className={slidesIn ? 'starting:translate-x-full' : undefined}
      returnFocus={back}
    >
      <Drawer.Header title={title} titleRef={heading} description={description} onClose={onClose} />
      <Drawer.Body className={hasColumns ? 'overflow-hidden! p-0!' : undefined}>
        {hasColumns ? children : <div className="flex flex-col gap-6">{children}</div>}
      </Drawer.Body>
      {(hasClose || reset !== undefined || Boolean(actions)) && (
        // One line, buttons alone, each with its words and no icon; the arrow says that one opens a menu.
        <Drawer.Footer className="flex-nowrap whitespace-nowrap [&_button_svg:not(.lucide-chevron-down)]:hidden">
          {hasClose && (
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          )}
          {reset && (
            <Button variant="secondary" disabled={!reset.isOn} onClick={reset.onReset}>
              Reset
            </Button>
          )}
          <span className="me-auto" />
          {actions}
        </Drawer.Footer>
      )}
    </Drawer>
  );
}

/** A part of a drawer, under its title. `end`: what the title says beside its name. */
export function DrawerSection({
  title,
  end,
  children,
}: {
  title: string;
  end?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
        {title}
        {end}
      </h3>
      {children}
    </section>
  );
}
