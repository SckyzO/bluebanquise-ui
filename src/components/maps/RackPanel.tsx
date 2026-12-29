// A rack or a slice opened from the map, at the side: its nodes with their state, what is wrong on
// them in the words of Operations, and the way to act on them.
import { Button, Drawer, NodeStateBar } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { useConfig } from '../../config';
import type { Host, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { hasSlurm, hasSupervision } from '../../data/packs';
import { useSnapshot, useSource } from '../../data/source';
import type { Unit } from '../../data/units';
import { ChipBadge } from '../../pages/operations/itemCells';
import { missingTitle } from '../../pages/operations/missing';
import { nodeCount } from '../../pages/operations/planned';
import { titleOf } from '../../pages/operations/rows';
import { useOperations } from '../../pages/operations/useOperations';
import { backToOpener } from '../actions/backToOpener';
import { menuItems, type MenuItem } from '../actions/menuItems';
import { NodeActionDialogs, type NodeActionRequest } from '../actions/NodeActionDialogs';
import { hostLook, LAYER_MARKERS, stateLabel, type Layer, type StateKey } from '../mapLayers';
import { OperatorButton } from '../OperatorButton';
import { StateMark } from '../StateMark';
import { NodeSet } from '../table/cells';
import { listOf } from '../table/pageOf';
import { inSentence, unitLook } from './unitLook';
import { useLayerMarks } from './useRackLines';

const selectSnapshot = (s: Snapshot) => s;

// The actions on the whole rack, each with the pack it goes to.
const ACTIONS = [
  { key: 'drain', installed: hasSlurm },
  { key: 'maintStart', installed: hasSupervision },
] as const;

const TILE =
  'flex items-center gap-2 rounded-lg border border-gray-200 px-2 py-1 dark:border-gray-700';

function NodeTiles({
  hosts,
  layer,
  snapshot,
}: {
  hosts: readonly Host[];
  layer: Layer;
  snapshot: Snapshot;
}) {
  const { canRead } = useRole();
  const { marks, waiting } = useLayerMarks(layer);
  const whole = useConfig().operations.stormRackPercent;
  return (
    <ul aria-label="Nodes" className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-1.5">
      {hosts.map((host) => {
        const { state: cell, marker } = hostLook(host, layer, snapshot);
        // As the tiles of the map count it: a node may be down where its cell says drained.
        const { counts } = unitLook({ hosts: [host], size: 1 }, layer, snapshot, whole);
        const state = (Object.keys(counts)[0] as StateKey | undefined) ?? cell;
        const dot = LAYER_MARKERS[layer].find((m) => m.id === marker);
        const words = [
          waiting ? 'No data yet' : stateLabel(layer, state),
          ...(dot ? [inSentence(dot.label)] : []),
        ].join(', ');
        const face = (
          <>
            <span className="relative inline-flex">
              <StateMark look={marks[state]} />
              {dot && (
                <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-red-500 forced-color-adjust-none" />
              )}
            </span>
            <span className="truncate font-mono text-sm">{host.name}</span>
            <span className="sr-only">, {words}</span>
          </>
        );
        const title = `${host.name}, ${words}`;
        return (
          <li key={host.name} className="min-w-0">
            {canRead ? (
              <Link
                to={`/hosts/${host.name}`}
                title={title}
                className={`${TILE} focus-visible:focus-indicator hover:border-brand-500`}
              >
                {face}
              </Link>
            ) : (
              <span title={title} className={TILE}>
                {face}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface RackPanelProps {
  unit: Unit;
  layer: Layer;
  onClose: () => void;
}

export function RackPanel({ unit, layer, onClose }: RackPanelProps) {
  const snapshot = useSnapshot(selectSnapshot);
  const { can } = useSource();
  const { role, canRead } = useRole();
  const timeZone = useTimeZone();
  const navigate = useNavigate();
  const whole = useConfig().operations.stormRackPercent;
  const { states } = useLayerMarks(layer);
  const { stages, waiting } = useOperations('today', 'cause', { watch: false });
  const [request, setRequest] = useState<NodeActionRequest | null>(null);
  const closeRequest = useCallback(() => setRequest(null), []);
  const see = useRef<HTMLButtonElement>(null);

  // The hosts it was opened with, as they are now: one that left the rack is not shown, and a slice
  // loses the one that got a rack.
  const rack = unit.kind === 'rack' ? unit.name : null;
  const opened = new Set(unit.hosts.map((h) => h.name));
  const hosts = snapshot.hosts.filter((h) => opened.has(h.name) && h.rack === rack);
  const gone = hosts.length === 0;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  if (gone) return null;

  const names = hosts.map((h) => h.name);
  const held = new Set(names);
  const set = fold(names);
  const to = listOf(set);
  const groups = [...new Set(hosts.map((h) => h.group))].join(', ');
  const { counts } = unitLook({ hosts, size: hosts.length }, layer, snapshot, whole);
  const causes = stages.rows.flatMap((row) => {
    const here = row.hosts.filter((name) => held.has(name)).length;
    // A return to production is nothing that is wrong.
    return row.item !== null && here > 0 ? { row, chip: row.item.chip, here } : [];
  });
  const items = menuItems(hosts, {
    role,
    can,
    sources: snapshot.sources,
    silences: snapshot.silences,
  });
  const actions = canRead
    ? ACTIONS.flatMap(({ key, installed }) =>
        installed(snapshot) ? (items.find((i) => i.key === key) ?? []) : []
      )
    : [];

  const act = (item: MenuItem) => (e: MouseEvent<HTMLButtonElement>) => {
    // The action may leave its button disabled, a new element: the focus then goes to See in Hosts.
    const opener = { current: e.currentTarget };
    setRequest({ item, returnFocus: backToOpener(opener, () => see.current) });
  };

  return (
    <>
      <Drawer open onClose={onClose} size="lg">
        <Drawer.Header title={unit.kind === 'rack' ? `Rack ${unit.name}` : set} onClose={onClose} />
        <Drawer.Body>
          <div className="flex flex-col gap-4">
            <p className="flex min-w-0 text-sm">
              <NodeSet hosts={names} />
              <span>
                , {nodeCount(names.length)}, {groups}
              </span>
            </p>
            <NodeStateBar states={states} counts={counts} labels={{ empty: 'No data yet' }} />
            <NodeTiles hosts={hosts} layer={layer} snapshot={snapshot} />
            <section aria-labelledby="rack-wrong" className="flex flex-col gap-2 text-sm">
              <h3 id="rack-wrong" className="font-semibold">
                What is wrong
              </h3>
              {causes.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {causes.map(({ row, chip, here }) => (
                    <li key={row.hosts.join(' ')} className="flex flex-wrap items-center gap-2">
                      <ChipBadge chip={chip} />
                      <span className="wrap-anywhere">
                        {titleOf(row, canRead)}, {nodeCount(here)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-(--color-text-secondary)">
                  {/* With a source that has no fresh data, none found is not none. */}
                  {waiting.detected
                    ? missingTitle(waiting.detected, snapshot.now, timeZone)
                    : 'Nothing is wrong on these nodes.'}
                </p>
              )}
            </section>
          </div>
        </Drawer.Body>
        <Drawer.Footer className="flex-wrap">
          {to !== null && (
            <Button
              ref={see}
              variant="secondary"
              onClick={() => {
                onClose();
                void navigate(to);
              }}
            >
              See in Hosts
            </Button>
          )}
          {actions.map((item) => (
            <OperatorButton
              key={item.key}
              needs="actions"
              why={item.disabled}
              variant="secondary"
              onClick={act(item)}
            >
              {item.label}
            </OperatorButton>
          ))}
        </Drawer.Footer>
      </Drawer>
      <NodeActionDialogs request={request} context={null} prefill="" onClose={closeRequest} />
    </>
  );
}
