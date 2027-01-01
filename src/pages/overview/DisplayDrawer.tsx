// What "Display" opens: the lines of widgets, and the look of the page. Each choice applies at once.
import { Button, Drawer, IconButton, SegmentedControl, Toggle } from '@sckyzo/cosmos-react';
import { ArrowDown, ArrowUp, Lock, Plus, X } from 'lucide-react';
import { useId, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useWindow } from '../../components/table/widths';
import {
  addWidget,
  moveLine,
  moveWidget,
  shownLines,
  takeOff,
  WIDGET_INFO,
  withOthers,
  type Step,
  type WidgetForms,
  type WidgetId,
  type WidgetLines,
} from '../../components/widgetLines';
import { DisplayLook } from './DisplayLook';
import { useOverviewChoices } from './overviewChoices';
import { MapDrawing, NeedsDrawing } from './widgets/drawings';
import { placeOf, WIDGETS } from './widgets/registry';
import { useWidgetSite } from './widgets/useWidgetSite';

const IDS = Object.keys(WIDGET_INFO) as WidgetId[];
const STEPS = [-1, 1] as const;
/** The first line of widgets: "What needs someone" and the map are line 1. */
const FIRST = 2;

const EDGE = 'border-gray-200 dark:border-gray-700';

/** What a button does, to find it again once the lines have changed. */
type Action = `${WidgetId | `line ${number}`} ${Step}` | `${WidgetId} ${'off' | 'add'}`;

/** The page is often below the window, and under the drawer. */
function scrollTo(part: WidgetId | 'map') {
  const isReduced =
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';
  document
    .getElementById(placeOf(part))
    ?.scrollIntoView({ block: 'nearest', behavior: isReduced ? 'instant' : 'smooth' });
}

function Act({
  action,
  label,
  icon: Icon,
  disabled,
  onClick,
}: {
  action: Action;
  label: string;
  icon: ComponentType<{ 'aria-hidden': true }>;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <IconButton
      data-action={action}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="text-gray-600 disabled:pointer-events-none disabled:opacity-25 dark:text-gray-300"
      onClick={onClick}
    >
      <Icon aria-hidden />
    </IconButton>
  );
}

function Block({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`rounded-lg border ${EDGE}`}>
      <div className={`flex min-h-9 items-center justify-between border-b ps-3 pe-1 ${EDGE}`}>
        <h4 id={id} className="text-xs font-medium text-(--color-text-secondary)">
          {title}
        </h4>
        <div className="flex items-center">{actions}</div>
      </div>
      <div className="py-1 ps-3 pe-1">{children}</div>
    </section>
  );
}

function Row({
  title,
  words,
  form,
  Drawing,
  children,
}: {
  title: string;
  words: string;
  /** In the place of the words. */
  form?: ReactNode;
  Drawing: ComponentType;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <Drawing />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {form ?? <p className="text-xs text-(--color-text-secondary)">{words}</p>}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

const WidgetRow = ({
  id,
  form,
  children,
}: {
  id: WidgetId;
  form?: ReactNode;
  children: ReactNode;
}) => (
  <Row
    title={WIDGET_INFO[id].title}
    words={WIDGETS[id].words}
    form={form}
    Drawing={WIDGETS[id].Drawing}
  >
    {children}
  </Row>
);

const hasForms = (id: WidgetId): id is keyof WidgetForms => 'forms' in WIDGET_INFO[id];

/** `returnFocus`: the button that opens it, which is another one once the window is that of a phone. */
export function DisplayDrawer({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { map, widgets, forms, set, isKept, forget } = useOverviewChoices();
  const { phone } = useWindow();
  const site = useWidgetSite();
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Numbered, so that a screen reader hears the same words again.
  const [said, setSaid] = useState({ words: '', n: 0 });
  const say = (words: string) => setSaid(({ n }) => ({ words, n: n + 1 }));

  const isOffered = (id: WidgetId) => WIDGETS[id].isOffered(site);
  const lines = shownLines(widgets, isOffered);
  const placed = lines.flat();
  const hidden = IDS.filter((id) => isOffered(id) && !placed.includes(id));

  /** The first of these buttons that is there and on takes the focus: the one pressed may be gone. */
  const put = (next: WidgetLines, words: string, focus: Action[], goTo: WidgetId | undefined) => {
    flushSync(() => {
      set({ widgets: withOthers(next, widgets, isOffered, WIDGET_INFO) });
      say(words);
    });
    const buttons = [...body.current!.querySelectorAll<HTMLButtonElement>('[data-action]')];
    for (const action of focus) {
      const button = buttons.find((b) => b.dataset.action === action && !b.disabled);
      if (button === undefined) continue;
      button.focus();
      break;
    }
    if (goTo !== undefined) scrollTo(goTo);
  };
  const whereIs = (id: WidgetId, among: WidgetLines) => {
    const at = among.findIndex((line) => line.includes(id));
    const line = among[at]!;
    return `${WIDGET_INFO[id].title}: line ${at + FIRST}, place ${line.indexOf(id) + 1} of ${line.length}`;
  };
  const other = (by: Step): Step => (by === 1 ? -1 : 1);

  const arrowsOf = (id: WidgetId) =>
    STEPS.map((by) => {
      const next = moveWidget(lines, id, by, WIDGET_INFO);
      return (
        <Act
          key={by}
          action={`${id} ${by}`}
          label={`Move ${WIDGET_INFO[id].title} ${by === 1 ? 'down' : 'up'}`}
          icon={by === 1 ? ArrowDown : ArrowUp}
          disabled={next === lines}
          onClick={() => put(next, whereIs(id, next), [`${id} ${by}`, `${id} ${other(by)}`], id)}
        />
      );
    });
  const formOf = (id: keyof WidgetForms) => (
    <SegmentedControl
      size="sm"
      className="mt-1"
      aria-label={`${WIDGET_INFO[id].title}, its form`}
      options={Object.entries(WIDGET_INFO[id].forms).map(([value, label]) => ({ value, label }))}
      value={forms[id]}
      onChange={(form) => {
        flushSync(() => set({ forms: { [id]: form } as Partial<WidgetForms> }));
        scrollTo(id);
      }}
    />
  );
  const lineArrowsOf = (at: number) =>
    STEPS.map((by) => {
      const next = moveLine(lines, at, by);
      const [from, to] = [at + FIRST, at + by + FIRST];
      return (
        <Act
          key={by}
          action={`line ${from} ${by}`}
          label={`Move line ${from} ${by === 1 ? 'down' : 'up'}`}
          icon={by === 1 ? ArrowDown : ArrowUp}
          disabled={next === lines}
          onClick={() =>
            put(
              next,
              `Line ${from} is now line ${to}`,
              [`line ${to} ${by}`, `line ${to} ${other(by)}`],
              lines[at]![0]
            )
          }
        />
      );
    });
  const remove = (id: WidgetId) => {
    const line = lines.find((one) => one.includes(id))!;
    put(
      takeOff(lines, id),
      `${WIDGET_INFO[id].title}: not on the page`,
      [`${id} add`],
      line.find((one) => one !== id)
    );
  };
  const add = (id: WidgetId) => {
    const next = addWidget(lines, id, WIDGET_INFO);
    put(next, whereIs(id, next), [`${id} -1`, `${id} 1`, `${id} off`], id);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      // The page behind stays in use, to see what changes. A phone has no room for both.
      withBackdrop={phone}
      width={phone ? 'w-full' : 'w-[32.5rem]'}
      initialFocus="title"
      returnFocus={returnFocus}
    >
      <Drawer.Header
        titleRef={title}
        title="Display"
        description="The page changes as you choose. Kept in this browser, for you alone."
      />
      <Drawer.Body>
        <p role="status" className="sr-only">
          <span key={said.n}>{said.words}</span>
        </p>
        <div ref={body} className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Widgets</h3>
          <Block title="Line 1, always first">
            <Row
              title="What needs someone"
              words="Issues that nobody has taken come first"
              Drawing={NeedsDrawing}
            >
              <span className="flex items-center gap-1.5 pe-2 text-xs text-(--color-text-secondary)">
                <Lock aria-hidden className="size-3.5" />
                Always here
              </span>
            </Row>
            <Row title="Cluster map" words="Beside the list, a mark per host" Drawing={MapDrawing}>
              <span className="me-1.5">
                <Toggle
                  aria-label="Cluster map"
                  checked={map}
                  onChange={(next) => {
                    flushSync(() => set({ map: next }));
                    scrollTo('map');
                  }}
                />
              </span>
            </Row>
          </Block>
          {lines.map((line, at) => (
            <Block key={line.join(' ')} title={`Line ${at + FIRST}`} actions={lineArrowsOf(at)}>
              {line.map((id) => (
                <WidgetRow key={id} id={id} form={hasForms(id) ? formOf(id) : undefined}>
                  {arrowsOf(id)}
                  <Act
                    action={`${id} off`}
                    label={`Take ${WIDGET_INFO[id].title} off the page`}
                    icon={X}
                    onClick={() => remove(id)}
                  />
                </WidgetRow>
              ))}
            </Block>
          ))}
          {hidden.length > 0 && (
            <Block title="Not on the page">
              {hidden.map((id) => (
                <WidgetRow key={id} id={id}>
                  <Button
                    data-action={`${id} add`}
                    variant="secondary"
                    size="sm"
                    icon={Plus}
                    className="me-2"
                    aria-label={`Add ${WIDGET_INFO[id].title}`}
                    onClick={() => add(id)}
                  >
                    Add
                  </Button>
                </WidgetRow>
              ))}
            </Block>
          )}
          <h3 className="mt-3 text-sm font-semibold">Look of the page</h3>
          <DisplayLook />
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <Button
          variant="ghost"
          size="sm"
          disabled={!isKept}
          onClick={() => {
            forget();
            say("Back to the site's choice");
            // It is off after its own click, which would leave the focus nowhere.
            title.current?.focus();
          }}
        >
          Back to the site&apos;s choice
        </Button>
        <Button size="sm" onClick={onClose}>
          Done
        </Button>
      </Drawer.Footer>
    </Drawer>
  );
}
