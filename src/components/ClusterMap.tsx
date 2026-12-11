import { toast } from '@sckyzo/cosmos-react';
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { useNavigate } from 'react-router';
import { useRole } from '../app/role';
import type { Host, Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import {
  cellClass,
  HIDDEN_ERROR_SWATCH,
  hostRows,
  LAYER_LABELS,
  legend,
  QUIET,
  stateClass,
  stateLabel,
  type Layer,
} from './mapLayers';

// The big groups take the full width; the others sit side by side.
const BIG_GROUPS = new Set(['fn_compute', 'fn_gpu']);
const SMALL_GROUP_COLUMNS = 13;

const wholeSnapshot = (s: Snapshot) => s;

export interface ClusterMapProps {
  layer: Layer;
  /** Group ids to draw, in order. Default: every group of the cluster, the big ones first. */
  groups?: string[];
  /** Replaces the default click (host page for an operator, a toast for a viewer). */
  onHostClick?: (name: string) => void;
}

// One cell: a native button, so Enter and Space click it. Memoized on strings: a tick re-renders
// only the cells whose state changed.
const Cell = memo(function Cell({
  name,
  className,
  label,
  tabbable,
}: {
  name: string;
  className: string;
  label: string;
  tabbable: boolean;
}) {
  return (
    <button
      type="button"
      data-host={name}
      aria-label={label}
      tabIndex={tabbable ? 0 : -1}
      className={`${className} focus-visible:focus-indicator cursor-pointer hover:z-10 hover:scale-[1.45] hover:shadow-[0_0_0_2px_var(--color-bg-panel),0_0_0_3px_var(--color-text-primary)] focus-visible:z-10`}
    />
  );
});

const hostOf = (target: EventTarget | null): string | null =>
  (target as Element | null)?.closest<HTMLElement>('[data-host]')?.dataset.host ?? null;

// The cell above or below `from`: the next row in that direction, the closest column in it.
function neighbour(cells: HTMLElement[], from: HTMLElement, down: boolean): HTMLElement | null {
  const origin = from.getBoundingClientRect();
  const rects = cells.map((c) => c.getBoundingClientRect());
  let row: number | null = null;
  for (const r of rects) {
    if (down ? r.top > origin.top : r.top < origin.top) {
      if (row === null || (down ? r.top < row : r.top > row)) row = r.top;
    }
  }
  if (row === null) return null;
  let best: HTMLElement | null = null;
  let gap = Infinity;
  rects.forEach((r, i) => {
    const d = Math.abs(r.left - origin.left);
    if (r.top === row && d < gap) {
      best = cells[i];
      gap = d;
    }
  });
  return best;
}

export function ClusterMap({ layer, groups, onHostClick }: ClusterMapProps) {
  const snapshot = useSnapshot(wholeSnapshot);
  const { canAct } = useRole();
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  // The host under the pointer or the focus: one shared tooltip, not one per cell.
  const [tipHost, setTipHost] = useState<string | null>(null);
  // Roving tabindex: one cell is a tab stop, the arrow keys move it.
  const [active, setActive] = useState<string | null>(null);

  const sections = useMemo(() => {
    const byGroup = new Map<string, Host[]>();
    for (const h of snapshot.hosts) {
      const list = byGroup.get(h.group);
      if (list) list.push(h);
      else byGroup.set(h.group, [h]);
    }
    const ids =
      groups ?? [...byGroup.keys()].sort((a, b) => +BIG_GROUPS.has(b) - +BIG_GROUPS.has(a));
    return ids.flatMap((id) => {
      const hosts = byGroup.get(id);
      return hosts ? [{ id, hosts }] : [];
    });
  }, [snapshot.hosts, groups]);

  const tabStop = sections.some((s) => s.hosts.some((h) => h.name === active))
    ? active
    : (sections[0]?.hosts[0]?.name ?? null);

  // The grid is one memoized element: moving the pointer re-renders the tooltip, not 488 cells.
  const grid = useMemo(
    () =>
      sections.map(({ id, hosts }) => {
        const notable = legend(layer, snapshot, hosts).filter(
          (e) => e.count > 0 && !QUIET.has(e.key)
        );
        const big = BIG_GROUPS.has(id);
        return (
          <section
            key={id}
            aria-label={`${id}, ${hosts.length} hosts`}
            className={`rounded-lg border border-(--color-border) p-3 ${big ? 'basis-full' : ''}`}
          >
            <header className="mb-2 flex flex-wrap items-baseline gap-x-3 text-xs">
              <b className="font-mono">{id}</b>
              <span className="text-(--color-text-secondary)">{hosts.length} hosts</span>
              {notable.map((e) => (
                <span
                  key={e.key}
                  className="inline-flex items-center gap-1 text-(--color-text-secondary)"
                >
                  <span aria-hidden className={`size-2.5 rounded-xs ${stateClass(e.key)}`} />
                  {e.count} {e.label.toLowerCase().split(' ')[0]}
                </span>
              ))}
            </header>
            <div
              className={`grid gap-[3px] ${big ? 'grid-cols-[repeat(auto-fill,14px)]' : ''}`}
              style={
                big
                  ? undefined
                  : {
                      gridTemplateColumns: `repeat(${Math.min(hosts.length, SMALL_GROUP_COLUMNS)}, 14px)`,
                    }
              }
            >
              {hosts.map((h) => (
                <Cell
                  key={h.name}
                  name={h.name}
                  className={cellClass(h, layer, snapshot)}
                  label={`${h.name}, ${stateLabel(h, layer, snapshot)}`}
                  tabbable={h.name === tabStop}
                />
              ))}
            </div>
          </section>
        );
      }),
    [sections, layer, snapshot, tabStop]
  );

  const tipRows = useMemo(() => {
    const host = tipHost === null ? undefined : snapshot.hosts.find((h) => h.name === tipHost);
    return host && { host, rows: hostRows(host, snapshot) };
  }, [tipHost, snapshot]);

  // Next to the pointer, kept inside the window.
  function placeTip() {
    const el = tip.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const { x, y } = pointer.current;
    let left = x + 16;
    let top = y + 16;
    if (left + width > window.innerWidth - 8) left = x - width - 16;
    if (top + height > window.innerHeight - 8) top = y - height - 16;
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${Math.max(8, top)}px`;
  }
  useLayoutEffect(placeTip, [tipRows]);

  function onPointerMove(e: PointerEvent) {
    pointer.current = { x: e.clientX, y: e.clientY };
    setTipHost(hostOf(e.target));
    placeTip();
  }

  function onFocus(e: FocusEvent) {
    const name = hostOf(e.target);
    if (name === null) return;
    setActive(name);
    setTipHost(name);
    const r = (e.target as HTMLElement).getBoundingClientRect();
    pointer.current = { x: r.right, y: r.bottom };
  }

  function onKeyDown(e: KeyboardEvent) {
    const from = (e.target as Element).closest<HTMLElement>('[data-host]');
    if (!from || !root.current) return;
    const cells = [...root.current.querySelectorAll<HTMLElement>('[data-host]')];
    const i = cells.indexOf(from);
    const target =
      e.key === 'ArrowRight'
        ? cells[i + 1]
        : e.key === 'ArrowLeft'
          ? cells[i - 1]
          : e.key === 'Home'
            ? cells[0]
            : e.key === 'End'
              ? cells[cells.length - 1]
              : e.key === 'ArrowDown' || e.key === 'ArrowUp'
                ? neighbour(cells, from, e.key === 'ArrowDown')
                : null;
    if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.preventDefault();
    target?.focus();
  }

  function onClick(e: MouseEvent) {
    const name = hostOf(e.target);
    if (name === null) return;
    if (onHostClick) onHostClick(name);
    else if (canAct) void navigate(`/hosts/${name}`);
    else
      toast.warning('Operator level needed', {
        description:
          'Viewers see the overview and the map. Host pages need the operator level, as in the BlueBanquise packs.',
      });
  }

  const items = legend(layer, snapshot);
  const hiddenErrors = snapshot.hosts.filter((h) => h.hiddenError).length;

  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {items.map((e) => (
          <li key={e.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-3 rounded-[3px] ${stateClass(e.key)}`} />
            {e.label} <b>{e.count}</b>
          </li>
        ))}
        {layer === 'fed' && (
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className={HIDDEN_ERROR_SWATCH} />
            Error under maintenance <b>{hiddenErrors}</b>
          </li>
        )}
      </ul>
      <div
        ref={root}
        role="group"
        aria-label={`Cluster map, ${LAYER_LABELS[layer]} layer`}
        className="flex flex-wrap gap-3"
        onClick={onClick}
        onFocus={onFocus}
        onBlur={() => setTipHost(null)}
        onKeyDown={onKeyDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setTipHost(null)}
      >
        {grid}
      </div>
      {tipRows && (
        <div
          ref={tip}
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-72 rounded-lg border border-(--color-border) bg-(--color-bg-elevated) p-3 text-xs shadow-lg"
        >
          <p className="mb-1 font-semibold">{tipRows.host.name}</p>
          {tipRows.rows.map((r) => (
            <p key={r.source} className="flex justify-between gap-4">
              <span className="text-(--color-text-secondary)">{r.source}</span>
              <span>{r.text}</span>
            </p>
          ))}
          <p className="mt-1 text-(--color-text-secondary)">
            {tipRows.host.group} · rack {tipRows.host.rack}
            {canAct ? ' · click to open' : ' · host pages need the operator level'}
          </p>
        </div>
      )}
    </div>
  );
}
