// What "Add widget" opens, and "Choose…" in Settings: the widgets that the page can have, beside
// those that it has, line by line. In a narrow window, one list after the other.
import { IconButton, SegmentedControl, Toggle } from '@sckyzo/cosmos-react';
import { ArrowDown, ArrowUp, Check, Lock, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type FocusEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { IconTip } from '../../components/IconTip';
import { useTwoColumns } from '../../components/table/widths';
import {
  addWidget,
  joinsLast,
  moveLine,
  moveWidget,
  placesLeft,
  shownLines,
  swapWidget,
  takeOff,
  WIDGET_INFO,
  withOthers,
  type Step,
  type WidgetForms,
  type WidgetId,
  type WidgetLines,
} from '../../components/widgetLines';
import { AddButton } from './AddButton';
import { useDrawerVoice } from './drawerVoice';
import { OverviewDrawer, type DrawerProps } from './OverviewDrawer';
import { useOverviewChoices, type WidgetChoices } from './overviewChoices';
import { MapDrawing, NeedsDrawing } from './widgets/drawings';
import { placeOf, WIDGETS } from './widgets/registry';
import { useWidgetSite } from './widgets/useWidgetSite';

const IDS = Object.keys(WIDGET_INFO) as WidgetId[];
const STEPS = [-1, 1] as const;
/** The first line of widgets: "What needs someone" and the map are line 1. */
const FIRST = 2;

const EDGE = 'border-gray-200 dark:border-gray-700';
const MUTED = 'text-xs text-(--color-text-secondary)';

/** What a button does, to find it again once the lines have changed. */
type Action = `${WidgetId | `line ${number}`} ${Step}` | `${WidgetId} ${'off' | 'add'}`;

/** The page is often below the window, and under the drawer. Settings has none of these parts. */
function scrollTo(part: WidgetId | 'map') {
  const isReduced =
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';
  document
    .getElementById(placeOf(part))
    ?.scrollIntoView({ block: 'nearest', behavior: isReduced ? 'instant' : 'smooth' });
}

const leftWords = (left: number) =>
  left === 0 ? 'full' : `${left} ${left === 1 ? 'place' : 'places'} left`;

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
    <IconTip content={label}>
      <IconButton
        data-action={action}
        aria-label={label}
        disabled={disabled}
        className="text-gray-600 disabled:pointer-events-none disabled:opacity-25 dark:text-gray-300"
        onClick={onClick}
      >
        <Icon aria-hidden />
      </IconButton>
    </IconTip>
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

/** A part of the page. `isNew`: the one just added. */
function Row({
  title,
  Drawing,
  isNew = false,
  detail,
  children,
}: {
  title: string;
  Drawing: ComponentType;
  isNew?: boolean;
  /** Under the title. */
  detail?: ReactNode;
  children: ReactNode;
}) {
  // No tint in the light themes: the gray words would lack contrast on it.
  const look = isNew ? 'ring-1 ring-brand-500 dark:bg-brand-500/15' : '';
  return (
    <div className={`flex items-center gap-3 rounded-md py-1.5 ps-2 ${look}`}>
      <Drawing />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {detail}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

const Heading = ({ id, children }: { id?: string; children: string }) => (
  <h3 id={id} className="mb-1.5 text-sm font-semibold">
    {children}
  </h3>
);

const hasForms = (id: WidgetId): id is keyof WidgetForms => 'forms' in WIDGET_INFO[id];

/** Of "Add widget": the choices of the reader, which the page behind shows at once. */
export const WidgetsDrawer = (props: DrawerProps) => (
  <WidgetsPanel
    choices={useOverviewChoices()}
    description="Kept in this browser, for you alone."
    reset="Back to the site's widgets"
    {...props}
  />
);

export function WidgetsPanel({
  choices: { map, widgets, forms, set, ofWidgets },
  description,
  reset,
  onTitle,
  ...props
}: DrawerProps & {
  choices: WidgetChoices;
  description: string;
  /** What is said once `choices` has forgotten what was chosen. */
  reset: string;
  /** Its title while it is on the page, then null, for what makes room beside it. A stable function. */
  onTitle?: (title: HTMLElement | null) => void;
}) {
  // With one column, the page has one widget a row, and a line is nothing to see.
  const hasColumns = useTwoColumns();
  const site = useWidgetSite();
  const body = useRef<HTMLDivElement>(null);
  const voice = useDrawerVoice();
  const { heading } = voice;
  useLayoutEffect(() => {
    onTitle?.(heading.current);
    return () => onTitle?.(null);
  }, [heading, onTitle]);
  /** What the button with the focus does, empty for one with no name. */
  const held = useRef<string | null>(null);
  const hold = (event: FocusEvent<HTMLElement>) => {
    held.current = event.target.dataset.action ?? '';
  };
  // One column or two: each button is then another element, and the focus went with the old one.
  useEffect(() => {
    if (held.current === null || document.activeElement !== document.body) return;
    const same = body.current!.querySelector<HTMLButtonElement>(
      `[data-action="${held.current}"]:enabled`
    );
    (same ?? heading.current)?.focus();
  }, [hasColumns, heading]);
  const listTitle = useId();
  const [added, setAdded] = useState<WidgetId | null>(null);

  const isOffered = (id: WidgetId) => WIDGETS[id].isOffered(site);
  const lines = shownLines(widgets, isOffered);
  const placed = lines.flat();
  // Without Slurm, "Load and power" is the power alone, which has its own widget.
  const listed = IDS.filter(
    (id) => isOffered(id) && (id !== 'load' || site.hasSlurm || placed.includes(id))
  );

  /** The first of these buttons that is there and on takes the focus: the one pressed may be gone. */
  const put = (next: WidgetLines, words: string, focus: Action[], goTo: WidgetId | undefined) => {
    flushSync(() => {
      set({ widgets: withOthers(next, widgets, isOffered, WIDGET_INFO) });
      voice.say(words);
    });
    const buttons = [...body.current!.querySelectorAll<HTMLButtonElement>('[data-action]')];
    const button = focus
      .map((action) => buttons.find((b) => b.dataset.action === action && !b.disabled))
      .find((b) => b !== undefined);
    (button ?? voice.heading.current)?.focus();
    // The whole line, in its column.
    button?.closest('section')?.scrollIntoView({ block: 'nearest' });
    if (goTo !== undefined) scrollTo(goTo);
  };
  const whereIs = (id: WidgetId, among: WidgetLines) => {
    const { title } = WIDGET_INFO[id];
    const all = among.flat();
    if (!hasColumns) return `${title}: place ${all.indexOf(id) + 1} of ${all.length}`;
    const at = among.findIndex((line) => line.includes(id));
    const line = among[at]!;
    return `${title}: line ${at + FIRST}, place ${line.indexOf(id) + 1} of ${line.length}`;
  };
  const other = (by: Step): Step => (by === 1 ? -1 : 1);

  const arrowsOf = (id: WidgetId) =>
    STEPS.map((by) => {
      const next = (hasColumns ? moveWidget : swapWidget)(lines, id, by, WIDGET_INFO);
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
  const remove = (id: WidgetId) => {
    const line = lines.find((one) => one.includes(id))!;
    put(
      takeOff(lines, id),
      `${WIDGET_INFO[id].title}: not on the page`,
      [`${id} add`],
      line.find((one) => one !== id)
    );
  };
  const addAs = (id: WidgetId, next: WidgetLines) => {
    setAdded(id);
    put(next, whereIs(id, next), [`${id} -1`, `${id} 1`, `${id} off`], id);
  };

  const wordsOf = (id: WidgetId) =>
    id === 'load' && !site.hasSlurm ? 'The power alone, without Slurm' : WIDGETS[id].words;
  /** In the list: the two halves of "Load and power" can be on the page with it. */
  const listWordsOf = (id: WidgetId) => {
    const isPlaced = (one: WidgetId) => placed.includes(one);
    if ((id === 'allocated' || id === 'power') && isPlaced('load')) {
      return `Also in ${WIDGET_INFO.load.title}`;
    }
    if (id === 'load' && isPlaced('allocated') && isPlaced('power')) {
      return 'Load and Power are there';
    }
    return wordsOf(id);
  };
  const lastLine = lines.at(-1);
  const lastFor = (id: WidgetId) =>
    lastLine === undefined
      ? null
      : {
          number: lines.length - 1 + FIRST,
          widget: WIDGET_INFO[lastLine.at(-1)!].title,
          hasRoom: joinsLast(lines, id, WIDGET_INFO),
        };
  const list = (ids: WidgetId[]) => (
    <ul aria-labelledby={listTitle}>
      {ids.map((id) => {
        const { Drawing } = WIDGETS[id];
        const at = lines.findIndex((line) => line.includes(id));
        return (
          <li key={id} className="flex items-center gap-3 py-1.5">
            <Drawing />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{WIDGET_INFO[id].title}</p>
              <p className={MUTED}>{listWordsOf(id)}</p>
            </div>
            {at >= 0 ? (
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium">
                <Check aria-hidden className="size-3.5 text-(--color-text-secondary)" />
                Line {at + FIRST}
              </span>
            ) : (
              <AddButton
                title={WIDGET_INFO[id].title}
                action={`${id} add` satisfies Action}
                last={hasColumns ? lastFor(id) : undefined}
                onAdd={() => addAs(id, addWidget(lines, id, WIDGET_INFO))}
                onNewLine={() => addAs(id, [...lines, [id]])}
              />
            )}
          </li>
        );
      })}
    </ul>
  );

  const firstLine = (
    <>
      <Row title="What needs someone" Drawing={NeedsDrawing}>
        <span className={`flex items-center gap-1.5 pe-2 ${MUTED}`}>
          <Lock aria-hidden className="size-3.5" />
          Always here
        </span>
      </Row>
      <Row title="Cluster map" Drawing={MapDrawing}>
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
    </>
  );
  const rows = (ids: readonly WidgetId[]) =>
    ids.map((id) => (
      <Row
        key={id}
        title={WIDGET_INFO[id].title}
        Drawing={WIDGETS[id].Drawing}
        isNew={id === added}
        detail={hasForms(id) ? formOf(id) : <p className={MUTED}>{wordsOf(id)}</p>}
      >
        {arrowsOf(id)}
        <Act
          action={`${id} off`}
          label={`Take ${WIDGET_INFO[id].title} off the page`}
          icon={X}
          onClick={() => remove(id)}
        />
      </Row>
    ));

  const notPlaced = listed.filter((id) => !placed.includes(id));
  const column = 'min-h-0 overflow-y-auto p-5';
  return (
    <OverviewDrawer
      title="Widgets"
      description={description}
      width={hasColumns ? 'work' : 'read'}
      voice={voice}
      reset={reset}
      of={ofWidgets}
      hasColumns={hasColumns}
      {...props}
    >
      {hasColumns ? (
        <div
          ref={body}
          onFocus={hold}
          className="grid h-full grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
        >
          <div className={column}>
            <Heading id={listTitle}>Add</Heading>
            {list(listed)}
          </div>
          <div className={`${column} border-s ${EDGE}`}>
            <Heading>On the page</Heading>
            <div className="flex flex-col gap-3">
              <Block title="Line 1, always first">{firstLine}</Block>
              {lines.map((line, at) => (
                <Block
                  key={line.join(' ')}
                  title={`Line ${at + FIRST}, ${leftWords(placesLeft(line, WIDGET_INFO))}`}
                  actions={lineArrowsOf(at)}
                >
                  {rows(line)}
                </Block>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div ref={body} onFocus={hold}>
          <Heading>On the page</Heading>
          {firstLine}
          {rows(placed)}
          {notPlaced.length > 0 && (
            <div className={`mt-3 border-t pt-3 ${EDGE}`}>
              <Heading id={listTitle}>Not on the page</Heading>
              <div className="ps-2">{list(notPlaced)}</div>
            </div>
          )}
        </div>
      )}
    </OverviewDrawer>
  );
}
