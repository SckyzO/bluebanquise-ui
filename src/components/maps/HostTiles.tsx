// The cluster map of a small cluster: a tile per host, by function group, that says without a
// pointer on it the state of the host and why it is out or what it runs. A viewer reads the name
// and the state alone.
import { Tooltip } from '@sckyzo/cosmos-react';
import { memo, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useRole } from '../../app/role';
import { countText } from '../../data/clusterSize';
import { hostNow } from '../../data/hostNow';
import { jobsByHost, knownJobs } from '../../data/jobsOnHosts';
import { useSnapshot } from '../../data/source';
import { unchanged } from '../../data/unchanged';
import {
  hostLook,
  LAYER_MARKERS,
  mapGroups,
  STATE_STATUS,
  stateLabel,
  type Layer,
} from '../mapLayers';
import { warnOperatorNeeded } from '../operatorNeeded';
import { StateMark } from '../StateMark';
import type { Mark } from './TileFace';
import { inSentence } from './unitLook';
import { useLayerMarks } from './useRackLines';

const TILE =
  'focus-visible:focus-indicator hover:border-brand-500 block h-full w-full cursor-pointer rounded-lg border border-gray-200 px-2.5 py-1.5 text-left dark:border-gray-700';

// Drawn again only for what it shows.
const HostTile = memo(function HostTile({
  name,
  label,
  mark,
  marker,
  fine,
  now,
  canRead,
}: {
  name: string;
  label: string;
  mark: Mark;
  /** What the dot on the mark says, null without one. */
  marker: string | null;
  fine: boolean;
  now: string;
  canRead: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const words = [name, label, marker, now].filter(Boolean).join(', ');
  const tile = {
    'aria-label': words,
    className: fine ? TILE : `${TILE} bg-gray-100 dark:bg-white/5`,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  };
  const face = (
    <>
      <span className="flex flex-wrap items-center gap-x-2">
        <span className="relative inline-flex">
          <StateMark look={mark} />
          {marker !== null && (
            <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-red-500 forced-color-adjust-none" />
          )}
        </span>
        <span className="min-w-0 font-mono text-sm font-semibold break-all">{name}</span>
        <span className="ml-auto text-xs text-(--color-text-secondary)">{label}</span>
      </span>
      {now !== '' && (
        <span title={now} className="block truncate text-xs text-(--color-text-secondary)">
          {now}
        </span>
      )}
    </>
  );
  return (
    <li className="relative min-w-0">
      {canRead ? (
        <Link to={`/hosts/${name}`} {...tile}>
          {face}
        </Link>
      ) : (
        <button type="button" onClick={warnOperatorNeeded} {...tile}>
          {face}
        </button>
      )}
      {/* The keyboard gets no title: the focus shows what is cut. There only while shown, as
          Cosmos keeps a closed tooltip in the page. */}
      {focused && now !== '' && (
        <span className="pointer-events-none absolute inset-0">
          <Tooltip content={words} open onOpenChange={setFocused} block describeTrigger={false}>
            <span className="block h-12" />
          </Tooltip>
        </span>
      )}
    </li>
  );
});

interface HostTilesProps {
  layer: Layer;
  /** The ids of the only groups to draw. Default: every group of the cluster. */
  groups?: string[];
}

export function HostTiles({ layer, groups }: HostTilesProps) {
  const { canRead } = useRole();
  const { marks, waiting } = useLayerMarks(layer);
  const select = useMemo(
    () =>
      unchanged((s) => {
        // A viewer is not given the reasons nor the jobs, in no part of the page.
        const jobs = canRead ? knownJobs(s) : null;
        const byHost = jobs && jobsByHost(jobs.running);
        return mapGroups(s, groups).map(({ id, hosts }) => ({
          id,
          tiles: hosts.map((host) => {
            const { state, marker } = hostLook(host, layer, s);
            const on = byHost && (byHost.get(host.name) ?? []);
            return {
              name: host.name,
              state,
              marker: marker ?? null,
              now: canRead ? hostNow(host, on) : '',
            };
          }),
        }));
      }),
    [layer, groups, canRead]
  );
  const drawn = useSnapshot(select);

  return (
    <div className="flex flex-col gap-3">
      {drawn.map(({ id, tiles }) => {
        const size = `${countText(tiles.length)} ${tiles.length === 1 ? 'host' : 'hosts'}`;
        return (
          <div key={id}>
            {/* The list below is named by the same words. */}
            <p aria-hidden="true" className="mb-1 text-xs">
              <span className="font-mono font-semibold">{id}</span>{' '}
              <span className="text-(--color-text-secondary)">{size}</span>
            </p>
            <ul
              aria-label={`${id}, ${size}`}
              className="grid grid-cols-[repeat(auto-fill,minmax(min(10.5rem,100%),1fr))] gap-2 max-[360px]:grid-cols-1"
            >
              {tiles.map(({ name, state, marker, now }) => {
                const dot = LAYER_MARKERS[layer].find((m) => m.id === marker);
                return (
                  <HostTile
                    key={name}
                    name={name}
                    label={waiting ? 'No data yet' : stateLabel(layer, state)}
                    mark={marks[state]}
                    marker={dot ? inSentence(dot.label) : null}
                    fine={STATE_STATUS[state] === 'OK'}
                    now={now}
                    canRead={canRead}
                  />
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
