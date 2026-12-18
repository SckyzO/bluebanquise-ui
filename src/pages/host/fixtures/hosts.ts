// Test helper: the hosts the host page's tests read, taken from the seeded simulator and bent
// where a case needs it: through the world and the wire formats, never by patching the model.
import type { Snapshot } from '../../../data/model';
import { fromWire } from '../../../data/normalize';
import { createSimulatorSource } from '../../../sim';
import { INVENTORY } from '../../../sim/inventory';
import { serialize } from '../../../sim/serialize';
import { createWorld } from '../../../sim/world';
import type { HostInput } from '../production';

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
  | 'c288'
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
  c288: 'c288',
  c001: 'c001',
  'stale-slurm': 'c098',
  'never-probed': 'c301',
  'never-operation': 'c001',
  'never-slurm': 'c001',
  'never-supervision': 'c001',
};

/** `host` reads another host of the same world, such as c017 under a Supervision that never answered. */
export function hostFixture(name: FixtureName, host: string = HOST_OF[name]): HostInput {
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
    snap = fromWire(wire, INVENTORY, world.now, 1);
  }
  const detail = source.hostDetail(host)!;
  return {
    detail: { ...detail, host: snap.hosts.find((h) => h.name === host)! },
    alerts: snap.alerts.filter((a) => a.host === host),
    events: snap.events.filter((e) => e.host === host),
    sources: snap.sources,
    now: snap.now,
  };
}
