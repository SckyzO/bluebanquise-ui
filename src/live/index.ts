// The DataSource of a live site. Nothing is read yet: the pages say which source they wait for.
import type { Snapshot, SourceTile } from '../data/model';
import type { Actions, DataSource, StoreActions } from '../data/source';

const refuse = (): never => {
  throw new Error('BBUI only reads this site');
};

const ACT: Actions = {
  ack: refuse,
  maintStart: refuse,
  maintStop: refuse,
  probe: refuse,
  drain: refuse,
  resume: refuse,
  power: refuse,
  silence: refuse,
  expireSilence: refuse,
};

const STORE: StoreActions = {
  addNote: refuse,
  recordAction: refuse,
  claim: refuse,
  release: refuse,
  markRead: refuse,
  reportFirstSeen: refuse,
  plan: refuse,
  cancelPlan: refuse,
  endPlan: refuse,
  addLogbookEntry: refuse,
  linkSilence: refuse,
};

const notConnected = () => Promise.reject(new Error('Not connected yet'));

const TILE: SourceTile = { state: 'unknown', text: '', version: null, asOf: 0, refresh: 30 };

const emptySnapshot = (now: number): Snapshot => ({
  now,
  hosts: [],
  sources: {
    supervision: TILE,
    operation: TILE,
    slurm: TILE,
    alertmanager: TILE,
    prometheus: TILE,
    loki: TILE,
  },
  alerts: [],
  silences: [],
  logs: [],
  jobs: { running: [], pending: [] },
  events: [],
  actions: [],
  notifications: [],
  metrics: { cpuAllocRatio: { name: '', points: [] }, gpuAllocRatio: { name: '', points: [] } },
  board: {
    revision: 0,
    claims: [],
    claimByHost: new Map(),
    plans: [],
    me: { user: '', lastVisit: null },
    lastUpdates: new Map(),
    back: [],
    sinceLastVisit: { notes: 0, maintenances: 0 },
    firstSeen: new Map(),
  },
});

/** The live site as a DataSource: an empty snapshot that never changes, and queries that fail. */
export function createLiveSource(): DataSource {
  const snapshot = emptySnapshot(Date.now());
  return {
    can: { actions: false, silences: false, store: false },
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    hostDetail: () => null,
    queryLogs: notConnected,
    tailLogs: () => () => {},
    queryRange: notConnected,
    queryGpuRange: notConnected,
    queryGpus: notConnected,
    queryJournal: notConnected,
    queryThread: notConnected,
    queryProbeGroups: notConnected,
    setTimeZone: () => {},
    act: ACT,
    store: STORE,
  };
}
