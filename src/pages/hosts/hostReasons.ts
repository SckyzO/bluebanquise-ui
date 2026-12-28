// Why a host is not OK, and since when: the signal that names it in Operations' Now, or, with none,
// what its packs do not say.
import { useMemo, useState } from 'react';
import { useRole } from '../../app/role';
import { POWER_LABEL, powerCellState, slurmCellState } from '../../components/mapLayers';
import { useConfig } from '../../config';
import { PACK_NAMES } from '../../data/actionNames';
import { notCheckedCount } from '../../data/checks';
import type { Host, PackId, Snapshot } from '../../data/model';
import { isInstalled, isLeftOut, PACKS } from '../../data/packs';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { itemsOf } from '../operations/issues';
import type { Item } from '../operations/types';
import { useErrorDetails, useMaintenanceDetails } from '../operations/useOperations';

/** `text` as the reader may see it, null when nothing says why; `since` is null when nobody knows. */
export interface HostReason {
  text: string | null;
  since: number | null;
}

type Reasons = ReadonlyMap<string, HostReason>;
type States = Pick<Snapshot, 'hosts' | 'sources' | 'reads'>;

/** Why a host that no signal names is not OK, by the packs its state counts. */
function unnamedReason(host: Host, { sources, reads }: States): string | null {
  const counts = (pack: PackId) =>
    isInstalled(sources[pack]) && !isLeftOut(pack, reads[`${pack}Summary`]);
  if (counts('operation') && powerCellState(host) === 'bmc') return POWER_LABEL.bmc;
  if (counts('supervision') && reads.supervisionSummary.asOf === null) {
    return `No data yet from ${PACK_NAMES.supervision}`;
  }
  if (counts('supervision') && host.noneChecked) return notCheckedCount(host.notChecked);
  if (host.neverProbed) return 'Never probed';
  if (counts('slurm') && slurmCellState(host) === 'resuming') return 'Slurm: resuming';
  if (host.fed !== 'unknown') return null;
  const old = PACKS.find((pack) => counts(pack) && host.packs[pack] === 'unknown');
  return old === undefined ? null : `No fresh data from ${PACK_NAMES[old]}`;
}

/**
 * The reason of each host whose state is not OK, by name. `items` are Now's: a host is in one at
 * most, which holds the signal that put it there. Without `canRead`, no text that someone typed.
 */
export function reasonsOf(snapshot: States, items: readonly Item[], canRead: boolean): Reasons {
  const signals = new Map(items.flatMap((item) => [...item.signals]));
  const reasons = new Map<string, HostReason>();
  for (const host of snapshot.hosts) {
    if (host.fed === 'ok') continue;
    const signal = signals.get(host.name);
    reasons.set(
      host.name,
      signal === undefined
        ? { text: unnamedReason(host, snapshot), since: null }
        : { text: canRead ? signal.label : signal.publicLabel, since: signal.since }
    );
  }
  return reasons;
}

const isSame = (a: Reasons, b: Reasons) =>
  a.size === b.size &&
  [...a].every(([name, { text, since }]) => {
    const other = b.get(name);
    return other !== undefined && other.text === text && other.since === since;
  });

/** Gives the reasons it gave last while the next ones say the same. */
function keepLast(): (next: Reasons) => Reasons {
  let last: Reasons = new Map();
  return (next) => {
    if (!isSame(last, next)) last = next;
    return last;
  };
}

/**
 * `reasonsOf` the snapshot, from the items as `useOperations` computes them. Its component renders
 * at every tick of the clock, but the Map is the same object until a reason changes: what is
 * memoized on it is kept.
 */
export function useHostReasons(): Reasons {
  const snapshot = useSnapshot(selectSnapshot);
  const details = useMaintenanceDetails();
  const inError = useErrorDetails();
  const {
    operations: config,
    alerts: { hostDown },
  } = useConfig();
  const { canRead } = useRole();
  const [keep] = useState(keepLast);
  return useMemo(() => {
    const read = new Map([...details, ...inError]);
    const items = itemsOf(snapshot, snapshot.board, read, config, hostDown);
    return keep(reasonsOf(snapshot, items, canRead));
  }, [snapshot, details, inError, config, hostDown, canRead, keep]);
}
