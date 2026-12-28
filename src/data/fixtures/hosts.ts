// Test helper: the hosts the data and host page tests read, taken from the seeded simulator and
// bent where a case needs it: through the world and the wire formats, never by patching the model.
import type { HostDetail, HostRead, HostStore, ProbeConfig, ReadFailure, Snapshot } from '../model';
import { createSimulatorSource } from '../../sim';
import { serialize } from '../../sim/serialize';
import { createWorld } from '../../sim/world';
import type { HostInput } from '../production';
import { readWire } from './snapshot';

export type FixtureName =
  | 'c017'
  | 'c017-mockup'
  | 'c098'
  | 'g013'
  | 'c211'
  | 'c212'
  | 'c145'
  | 'c330'
  | 'io01'
  | 'svc4'
  | 'mg1'
  | 'c001'
  | 'stale-slurm'
  | 'never-probed'
  | 'never-operation'
  | 'never-slurm'
  | 'never-supervision';

const HOST_OF: Record<FixtureName, string> = {
  c017: 'c017',
  'c017-mockup': 'c017',
  c098: 'c098',
  g013: 'g013',
  c211: 'c211',
  c212: 'c212',
  c145: 'c145',
  c330: 'c330',
  io01: 'io01',
  svc4: 'svc4',
  mg1: 'mg1',
  c001: 'c001',
  'stale-slurm': 'c098',
  'never-probed': 'c301',
  'never-operation': 'c001',
  'never-slurm': 'c001',
  'never-supervision': 'c001',
};

/** A host with every part of it, as the simulator gives it. */
export type WholeDetail = HostDetail & { supervision: { config: ProbeConfig }; store: HostStore };
export type WholeInput = HostInput & { detail: WholeDetail };

/** What the simulator says of a host, none of its parts missing. */
export function wholeDetail(read: HostRead): WholeDetail {
  if (read?.status !== 'ready' || !read.supervision?.config || !read.store) {
    throw new Error('A part of this host is missing');
  }
  return read as WholeDetail;
}

/** The same host before BBUI's store has said what it keeps of it: the claim its board gives, alone. */
export function storeUnread(input: WholeInput, failure: ReadFailure | null = null): WholeInput {
  const { detail } = input;
  const store = { claim: detail.store.claim, notes: [], logbook: [] };
  const reads = { ...detail.reads, store: { asOf: null, failure } };
  return { ...input, detail: { ...detail, store, reads } };
}

/** The same host on a site without Supervision: its summary is a 404, and nothing gives its events. */
export function withoutSupervision(input: WholeInput): WholeInput {
  const failure: ReadFailure = {
    kind: 'absent',
    message: 'Supervision is not installed.',
    since: 1,
    count: 1,
    refusedLogin: false,
  };
  const supervision = { ...input.sources.supervision, asOf: 0, failure };
  return { ...input, sources: { ...input.sources, supervision } };
}

/** `host` reads another host of the same world, such as c017 under a Supervision that never answered. */
export function hostFixture(name: FixtureName, host: string = HOST_OF[name]): WholeInput {
  const world = createWorld(Date.now());
  const node = world.byName.get(host)!;
  if (name === 'c017-mockup') {
    (node.slurm as NonNullable<typeof node.slurm>).reason = '[mlefevre] disk swap';
  }
  if (name === 'stale-slurm') {
    // Slurm's summary is four refresh periods old: normalize turns its hosts to unknown.
    world.packs.slurm.asOf = world.now - 4 * world.packs.slurm.refresh * 1000;
  }
  const source = createSimulatorSource(world);
  if (name === 'c017-mockup') source.act.maintStart([host], 'disk swap', 'mlefevre');
  if (name === 'io01') source.act.maintStart([host], 'RAID rebuild', 'jdoe');
  let snap: Omit<Snapshot, 'board'> = source.getSnapshot();
  const silent =
    name === 'never-operation'
      ? 'operation'
      : name === 'never-supervision'
        ? 'supervision'
        : name === 'never-slurm'
          ? 'slurm'
          : null;
  if (silent !== null) {
    // The pack did not answer: no summary, so no key for it on the host.
    const wire = serialize(world, world.now);
    wire.summaries = wire.summaries.filter((s) => s.pack !== silent);
    snap = readWire(wire, world.now);
  }
  const detail = wholeDetail(source.hostDetail(host));
  return {
    detail: { ...detail, host: snap.hosts.find((h) => h.name === host)! },
    alerts: snap.alerts.filter((a) => a.host === host),
    events: snap.events.filter((e) => e.host === host),
    sources: snap.sources,
    reads: snap.reads,
    now: snap.now,
  };
}
