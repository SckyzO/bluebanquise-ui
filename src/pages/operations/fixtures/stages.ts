// Test helper of the stages and rows of Now: the input of `stagesOf` with every part at a quiet
// default, the nodes in maintenance whose steps back are bent where a case needs it, the returns
// of Back today and the rows, by hand.
import { DEFAULT_OPERATIONS } from '../../../config';
import { startOfDay } from '../../../data/day';
import { CAN_ALL } from '../../../data/fixtures/can';
import type { BoardEntry, Claim, Host, HostDetail } from '../../../data/model';
import type { Row, StagesInput } from '../stages';
import type { BackRow } from '../types';
import { NOW, maintenanceDetail, makeBoard, makeHost, makeItem, makeSnapshot } from './ops';

/** Midnight UTC before NOW: where Back today starts. */
export const TODAY = startOfDay(NOW, 'UTC');

/**
 * An input with nothing in it, read by an operator on a source that can do everything, Back today
 * since midnight UTC, one row per item; `over` fills it.
 */
export function stagesInput(over: Partial<StagesInput> = {}): StagesInput {
  return {
    items: [],
    back: [],
    board: makeBoard(),
    snapshot: makeSnapshot(),
    details: new Map(),
    config: DEFAULT_OPERATIONS,
    window: { kind: 'today', from: TODAY },
    canRead: true,
    can: CAN_ALL,
    groupby: 'cause',
    ...over,
  };
}

export function makeClaim(id: string, hosts: string[], by: string, since = NOW): Claim {
  return { id, hosts, by, since };
}

/** A journal entry as the board gives it: by default jdoe's note on c001, now. */
export function makeEntry(over: Partial<BoardEntry> = {}): BoardEntry {
  return {
    id: 'n-1',
    kind: 'note',
    hosts: ['c001'],
    action: null,
    by: 'jdoe',
    at: NOW,
    outSince: null,
    text: 'rebooting it',
    ...over,
  };
}

/** A return to production: by default alice's on c088, 40 minutes before NOW, out since 3 h 52. */
export function makeBack(over: Partial<BackRow> = {}): BackRow {
  return {
    hosts: ['c088'],
    title: 'Fan replaced',
    by: 'alice',
    at: NOW - 40 * 60_000,
    outSince: NOW - (3 * 60 + 52) * 60_000,
    ...over,
  };
}

/**
 * A node in maintenance since `since`, drained by its author, as Supervision and Slurm say it, and
 * its detail. `record`: the time of a note on it (the record step); `probed`: the time of a pass where every
 * probe passed (the probe step once after the record).
 */
export function maintenanceNode(
  name: string,
  maintenance: { since: number; by: string; reason: string },
  steps: { record?: number; probed?: number } = {}
): { host: Host; detail: HostDetail } {
  const host = makeHost(name, {
    packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
    slurm: 'drain',
    slurmReason: `[${maintenance.by}] ${maintenance.reason}`,
    slurmReasonAt: maintenance.since,
  });
  const base = maintenanceDetail(host, maintenance);
  const { record, probed } = steps;
  return {
    host,
    detail: {
      ...base,
      supervision: {
        ...base.supervision,
        lastProbe: probed ?? null,
        probes:
          probed === undefined
            ? []
            : [{ id: 'ssh', label: 'SSH', args: '', ok: true, notChecked: false, output: '' }],
      },
      store: {
        ...base.store,
        notes:
          record === undefined
            ? []
            : [
                {
                  id: `n-${name}`,
                  hosts: [name],
                  text: 'swapped it',
                  removed: null,
                  by: maintenance.by,
                  at: record,
                },
              ],
      },
    },
  };
}

/** A row by hand: by default the Detected row of `makeItem`'s c001, nobody on it. */
export function makeRow(over: Partial<Row> = {}): Row {
  const item = over.item === undefined ? makeItem() : over.item;
  const hosts = over.hosts ?? item?.hosts ?? [];
  return {
    stage: 'detected',
    item,
    back: null,
    hosts,
    at: item?.start ?? NOW,
    who: { holders: [], total: hosts.length, mine: false, startedBy: null, unknown: false },
    lastUpdate: null,
    noUpdateFor: null,
    ready: 0,
    isNew: false,
    action: 'take',
    ...over,
  };
}
