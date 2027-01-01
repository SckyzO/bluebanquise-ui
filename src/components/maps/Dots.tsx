// The cluster map with a dot per node, for a large cluster: the lines of the map by rack, each rack
// a block of dots on a canvas. A canvas has nothing for the keyboard nor for a screen reader: the
// counts by state and the buttons of the whole racks above it say what its colors say.
import { Link, nodeGridStateClass, Tooltip, type NodeGridIntent } from '@sckyzo/cosmos-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { countText } from '../../data/clusterSize';
import { useSnapshot } from '../../data/source';
import { unchanged } from '../../data/unchanged';
import type { Unit } from '../../data/units';
import { ClusterMap } from '../ClusterMap';
import { LAYER_STATES, stateLabel, type Layer, type StateKey } from '../mapLayers';
import { lookOf } from '../nodeMapStyle';
import { dotStyle } from './dotColors';
import { stateOn, WAITING } from './unitLook';
import {
  useLayerMarks,
  useMarkGroups,
  useRackLines,
  useUnitOpener,
  wholeTiles,
  type Line,
} from './useRackLines';
import { WholeRack } from './WholeRack';
import { zonesOf } from './zones';

const DOT = 4;
const STEP = DOT + 1;
const ACROSS = 4;
// One pixel more between two racks than between two dots.
const RACK_STEP = ACROSS * STEP + 1;
const RACK_WIDTH = ACROSS * STEP - 1;
const LINE_GAP = 4;

/** A rack: the names of its nodes, in order, and the state of each. */
interface Block {
  name: string;
  nodes: { name: string; state: StateKey }[];
}

/** The top left corner of each dot, by rack, and the height they take. */
function placeDots(blocks: readonly Block[], width: number) {
  const perLine = Math.max(1, Math.floor((width + RACK_STEP - RACK_WIDTH) / RACK_STEP));
  const places: { x: number; y: number }[][] = [];
  let top = 0;
  for (let first = 0; first < blocks.length; first += perLine) {
    if (first > 0) top += LINE_GAP;
    let rows = 0;
    blocks.slice(first, first + perLine).forEach(({ nodes }, column) => {
      rows = Math.max(rows, Math.ceil(nodes.length / ACROSS));
      places.push(
        nodes.map((_, i) => ({
          x: column * RACK_STEP + (i % ACROSS) * STEP,
          y: top + Math.floor(i / ACROSS) * STEP,
        }))
      );
    });
    top += rows * STEP - 1;
  }
  return { places, height: top };
}

/** The width of an element, 0 before it is on the page. */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The pixels of the screen for one of the page: a zoom changes it, and another screen. */
function usePixelRatio(): number {
  const [ratio, setRatio] = useState(window.devicePixelRatio);
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${ratio}dppx)`);
    const change = () => setRatio(window.devicePixelRatio);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, [ratio]);
  return ratio;
}

/** A number that changes with the theme, whose classes are on the root of the page. */
function useThemeChanges(): number {
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setChanges((n) => n + 1));
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);
  return changes;
}

const swatchClass = (intent: NodeGridIntent) => nodeGridStateClass({ intent, fill: 'solid' });

/** The dots of one line, and the name of the one under the pointer. */
function DotLine({
  line,
  blocks,
  width,
  layer,
  waiting,
  intentOf,
  legend,
  theme,
  onOpen,
}: {
  line: Line;
  blocks: readonly Block[];
  width: number;
  layer: Layer;
  waiting: boolean;
  intentOf: (state: StateKey) => NodeGridIntent;
  /** The list whose marks have the colors of the dots. */
  legend: RefObject<HTMLElement | null>;
  theme: number;
  onOpen: (name: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ratio = usePixelRatio();
  const { places, height } = useMemo(() => placeDots(blocks, width), [blocks, width]);
  const [over, setOver] = useState<{ block: number; node: number } | null>(null);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (canvas === null || width === 0) return;
    // Every edge falls on a pixel of the screen, or a zoom would blur the dots.
    const px = (n: number) => Math.round(n * ratio);
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    canvas.style.width = `${canvas.width / ratio}px`;
    canvas.style.height = `${canvas.height / ratio}px`;
    const context = canvas.getContext('2d');
    if (context === null) return;
    const colors = new Map<string, string>();
    for (const mark of legend.current?.querySelectorAll<HTMLElement>('[data-state]') ?? []) {
      colors.set(mark.dataset.state!, getComputedStyle(mark).backgroundColor);
    }
    blocks.forEach(({ nodes }, block) =>
      nodes.forEach(({ state }, node) => {
        const { x, y } = places[block]![node]!;
        context.fillStyle = colors.get(waiting ? 'waiting' : state)!;
        context.fillRect(px(x), px(y), px(DOT), px(DOT));
      })
    );
    // `intentOf` and `theme` change the colors of the marks.
  }, [blocks, places, width, height, ratio, waiting, legend, intentOf, theme]);

  const dotAt = (e: MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    // The gap after a dot is its own, or the tooltip would blink from one to the next.
    for (const [block, dots] of places.entries()) {
      const node = dots.findIndex(
        (dot) => x >= dot.x && x < dot.x + STEP && y >= dot.y && y < dot.y + STEP
      );
      if (node >= 0) return { block, node };
    }
    return null;
  };
  // A finger has no tooltip to leave behind.
  const onPointerMove = (e: PointerEvent) => {
    const dot = e.pointerType === 'touch' ? null : dotAt(e);
    setOver((now) => (now?.block === dot?.block && now?.node === dot?.node ? now : dot));
  };
  const onClick = (e: MouseEvent) => {
    const dot = dotAt(e);
    if (dot === null) return;
    setOver(null);
    onOpen(blocks[dot.block]!.name);
  };

  // The nodes may have changed under a pointer that stays.
  const node = over && blocks[over.block]?.nodes[over.node];
  const place = over && places[over.block]?.[over.node];
  return (
    <div>
      <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-xs">
        <span className="font-mono font-semibold">{line.label}</span>
        <span className="text-(--color-text-secondary)">
          {`${countText(line.nodes)} ${line.nodes === 1 ? 'node' : 'nodes'}`}
          {line.out > 0 && `, ${countText(line.out)} out`}
        </span>
      </p>
      <div className="relative">
        <canvas
          ref={ref}
          className={`block ${node ? 'cursor-pointer' : ''}`}
          // From the first drawing: what measures the page reads it before the effect above.
          style={width === 0 ? undefined : { height }}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setOver(null)}
          onClick={onClick}
        />
        {node && place && (
          <span
            // Another dot is another tooltip, placed anew.
            key={node.name}
            className="pointer-events-none absolute size-1"
            style={{ left: place.x, top: place.y }}
          >
            <Tooltip
              content={
                <span className="flex items-center gap-1.5">
                  <span
                    className={`size-2 shrink-0 rounded-xs forced-color-adjust-none ${swatchClass(waiting ? WAITING.intent : intentOf(node.state))}`}
                  />
                  <span>
                    <span className="font-medium">{node.name}</span>
                    {`, ${waiting ? 'No data yet' : stateLabel(layer, node.state)}`}
                  </span>
                </span>
              }
              open
              onOpenChange={() => setOver(null)}
              block
              describeTrigger={false}
            >
              <span className="block size-1" />
            </Tooltip>
          </span>
        )}
      </div>
    </div>
  );
}

/** How many nodes are in each state, each with the color of its dots. */
function DotLegend({
  ref,
  layer,
  lines,
  waiting,
  intentOf,
}: {
  ref: RefObject<HTMLUListElement | null>;
  layer: Layer;
  lines: Line[];
  waiting: boolean;
  intentOf: (state: StateKey) => NodeGridIntent;
}) {
  const rows = waiting
    ? [{ id: 'waiting', intent: WAITING.intent, words: 'No data yet' }]
    : LAYER_STATES[layer].map(({ id, label }) => {
        const count = lines.reduce((n, line) => n + (line.counts[id] ?? 0), 0);
        return { id, intent: intentOf(id), words: `${label} ${countText(count)}` };
      });
  return (
    <ul
      ref={ref}
      aria-label="Nodes by state"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-(--color-text-secondary)"
    >
      {rows.map(({ id, intent, words }) => (
        <li key={id} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            data-state={id}
            className={`size-2.5 rounded-xs forced-color-adjust-none ${swatchClass(intent)}`}
          />
          {words}
        </li>
      ))}
    </ul>
  );
}

interface DotsProps {
  layer: Layer;
  /** The ids of the only groups to draw. Default: every group of the cluster. */
  groups?: string[];
  /** The names of the hosts picked: a whole rack with all of its own among them is pressed. */
  picked?: ReadonlySet<string>;
  onUnit: (unit: Unit) => void;
}

export function Dots({ layer, groups, picked, onUnit }: DotsProps) {
  const lines = useRackLines(layer, groups, picked);
  const markGroups = useMarkGroups(groups);
  const { waiting } = useLayerMarks(layer);
  const open = useUnitOpener(groups, onUnit);
  const { style: chosen } = useNodeMapStyle();
  const { style, replaced } = useMemo(() => dotStyle(chosen, layer), [chosen, layer]);
  const intentOf = useCallback(
    (state: StateKey) => lookOf(style, layer, state).intent,
    [style, layer]
  );
  // The dots of each line, in the order of `lines`.
  const select = useMemo(
    () =>
      unchanged((s) =>
        zonesOf(s.hosts, groups).zones.map(({ units }): Block[] =>
          units.map(({ name, hosts }) => ({
            name,
            nodes: hosts.map((h) => ({ name: h.name, state: stateOn(h, layer, s) })),
          }))
        )
      ),
    [layer, groups]
  );
  const blocks = useSnapshot(select);
  const theme = useThemeChanges();
  const legend = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);

  const total = (of: 'nodes' | 'out') => lines.reduce((n, line) => n + line[of], 0);
  const said = waiting
    ? 'no data yet'
    : `${total('out') > 0 ? countText(total('out')) : 'none'} out`;
  const whole = lines.flatMap(wholeTiles);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        {replaced && (
          <p className="text-xs text-(--color-text-secondary)">
            The colors here are those of Colorblind-safe: in your style, two states would have the
            same one.
          </p>
        )}
        <DotLegend ref={legend} layer={layer} lines={lines} waiting={waiting} intentOf={intentOf} />
        {whole.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {whole.map((tile) => (
              <WholeRack
                key={tile.name}
                tile={tile}
                layer={layer}
                look={lookOf(style, layer, tile.state)}
                onOpen={open}
              />
            ))}
          </div>
        )}
      </div>
      <div
        ref={box}
        role="img"
        aria-label={`${countText(total('nodes'))} ${total('nodes') === 1 ? 'host' : 'hosts'}, ${said}`}
        className="flex flex-col gap-2.5"
      >
        {lines.map((line, i) => (
          <DotLine
            key={line.key}
            line={line}
            blocks={blocks[i]!}
            width={width}
            layer={layer}
            waiting={waiting}
            intentOf={intentOf}
            legend={legend}
            theme={theme}
            onOpen={open}
          />
        ))}
      </div>
      <p className="text-xs text-(--color-text-secondary)">
        Each node is also in Racks, on the button above, and on the{' '}
        <Link href="/hosts" className="text-xs">
          Hosts page
        </Link>
        .
      </p>
      {markGroups.length > 0 && <ClusterMap layer={layer} groups={markGroups} />}
    </div>
  );
}
