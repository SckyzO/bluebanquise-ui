// Test helper: the hosts the host page's tests read, taken from the seeded simulator and bent
// where a case needs it.
import type { Alert, ClusterEvent, Host, HostDetail } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import type { HostInput } from './production';

export type FixtureName =
  | 'c017'
  | 'c017-mockup'
  | 'c098'
  | 'g013'
  | 'c211'
  | 'c212'
  | 'io01'
  | 'c001'
  | 'stale-slurm'
  | 'never-probed';

const HOST_OF: Record<FixtureName, string> = {
  c017: 'c017',
  'c017-mockup': 'c017',
  c098: 'c098',
  g013: 'g013',
  c211: 'c211',
  c212: 'c212',
  io01: 'io01',
  c001: 'c001',
  'stale-slurm': 'c098',
  'never-probed': 'c301',
};

export function hostFixture(name: FixtureName): HostInput {
  const source = createSimulatorSource();
  const snap = source.getSnapshot();
  const host = HOST_OF[name];
  const seeded = source.hostDetail(host) as HostDetail;
  let detail: HostDetail = seeded;
  let sources = snap.sources;
  const patchHost = (patch: Partial<Host>) => {
    detail = { ...detail, host: { ...detail.host, ...patch } };
  };

  if (name === 'c017-mockup') {
    patchHost({
      slurmReason: '[mlefevre] disk swap',
      packs: { ...detail.host.packs, supervision: 'maintenance' },
    });
    detail = {
      ...detail,
      supervision: {
        ...detail.supervision,
        maintenance: { since: snap.now - 2 * 3600e3, by: 'mlefevre', reason: 'disk swap' },
      },
    };
  }
  if (name === 'io01') {
    patchHost({ packs: { ...detail.host.packs, supervision: 'maintenance' } });
    detail = {
      ...detail,
      supervision: {
        ...detail.supervision,
        maintenance: { since: snap.now - 3600e3, by: 'jdoe', reason: 'RAID rebuild' },
      },
    };
  }
  if (name === 'stale-slurm') {
    const slurm = snap.sources.slurm;
    sources = {
      ...sources,
      slurm: { ...slurm, asOf: snap.now - 4 * slurm.refresh * 1000 },
    };
    patchHost({ packs: { ...detail.host.packs, slurm: 'unknown' } });
  }

  return {
    detail,
    alerts: snap.alerts.filter((a: Alert) => a.host === host),
    events: snap.events.filter((e: ClusterEvent) => e.host === host),
    sources,
    now: snap.now,
  };
}
