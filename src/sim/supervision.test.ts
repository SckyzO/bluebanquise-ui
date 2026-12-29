import { describe, expect, it } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import { NODE_TEMPERATURE } from '../data/promql';
import { passOf } from './checks';
import { gpuSample } from './metrics';
import { NO_BMC } from './operation';
import { demoValues } from './promEval';
import { serialize } from './serialize';
import { ack, maintStart, maintStop, probe, probePass, supervisionState } from './supervision';
import { STEPS } from './steps';
import { advance, createWorld, host, stopPrometheus, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
// A job id as request_probe of the pack writes it: uuid.uuid4, lower case, 8-4-4-4-12.
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const snapshot = (w: World) => readWire(serialize(w, w.now), w.now);
const kinds = (w: World, name: string) =>
  w.events
    .filter((e) => e.host === name)
    .map((e) => e.kind)
    .reverse();

describe('the baseline', () => {
  it('the events of a new world hold no Note', () => {
    expect(createWorld(NOW).events.filter((e) => (e.kind as string) === 'Note')).toEqual([]);
  });

  it('writes its Error and Action events as a pass does', () => {
    const events = createWorld(NOW).events.filter((e) => e.src === 'supervision');
    const texts = (kind: string) => events.filter((e) => e.kind === kind).map((e) => e.text);
    expect(texts('Error')).toContain('Failed: ssh_check_dmesg_errors');
    expect(texts('Error').filter((text) => !text.startsWith('Failed: '))).toEqual([]);
    expect(texts('Action')).toEqual(['on_fail exited with code 0']);
  });
});

describe('probePass', () => {
  it('an error stays latched after the probe passes again', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    h.faults = { ssh_check_services: 'slurmd inactive (failed)' };
    expect(probePass(w, h, NOW)).toBe(false);
    expect(h.sup.latched).toBe(true);

    h.faults = {};
    expect(probePass(w, h, NOW + 1000)).toBe(true);
    expect(h.sup.failed).toEqual({});
    expect(h.sup.latched).toBe(true);
    expect(kinds(w, 'c001')).toEqual(['Error']);
    const seen = snapshot(w).hosts.find((x) => x.name === 'c001');
    expect(seen).toMatchObject({ latched: true, packs: { supervision: 'error' } });
  });

  it('writes the Error event with the failed probes, once', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g001');
    h.faults = { ssh_check_gpu_nvidia: 'GPU 2: 91 C', drift: 'kernel differs' };
    probePass(w, h, NOW);
    probePass(w, h, NOW + 1000);
    expect(w.events.filter((e) => e.host === 'g001')).toMatchObject([
      { ts: NOW, kind: 'Error', text: 'Failed: ssh_check_gpu_nvidia, drift', user: 'supervision' },
    ]);
  });

  it('the seeded BMC failure of c330 follows its BMC: it passes once the BMC answers', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c330');
    expect(h.sup.failed).toHaveProperty('check_bmc');
    h.power = { state: 'on', detail: '' };
    probePass(w, h, NOW);
    expect(h.sup.failed).not.toHaveProperty('check_bmc');
  });

  it('writes the pack names in the event and the drain reason', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    h.faults = { ssh_check_dmesg_errors: 'EXT4-fs error' };
    probePass(w, h, NOW);
    expect(w.events.filter((e) => e.host === 'c001')).toMatchObject([
      { kind: 'Error', text: 'Failed: ssh_check_dmesg_errors' },
    ]);
    advance(w, NOW + 1600);
    expect(h.slurm).toMatchObject({ reason: 'supervision: ssh_check_dmesg_errors' });
  });

  it('lists the failures as the pack does, whatever the order of its checks', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g001');
    h.checks = { ...h.checks, probes: [...h.checks.probes].reverse() };
    h.power = { state: 'off', detail: '' };
    h.faults = { check_bmc: 'no answer' };
    probePass(w, h, NOW);
    const names = h.checks.probes.map((p) => p.id);
    // The probe on a query has no value on a host that is off: it is not checked.
    const middle = names
      .filter((n) => n !== 'ssh' && n !== 'drift' && !n.startsWith('check_prometheus'))
      .sort();
    expect(Object.keys(h.sup.failed)).toEqual(['ssh', ...middle, 'drift']);
    expect(middle[0]).toBe('check_bmc');
    expect(w.events[0].text).toBe(`Failed: ssh, ${middle.join(', ')}, drift`);
  });

  describe('ssh_check_gpu_nvidia', () => {
    // g042 with GPU 2 heated as the GPU scenario heats it, and its probe run with `args`.
    const hot = (args = '85') => {
      const w = createWorld(NOW);
      const h = host(w, 'g042');
      h.heat = 24;
      h.checks = {
        ...h.checks,
        probes: h.checks.probes.map((p) => (p.id === 'ssh_check_gpu_nvidia' ? { ...p, args } : p)),
      };
      // In whole degrees, as nvidia-smi writes them.
      const read = (g: number) =>
        Math.round(gpuSample(h, w.metrics.index.get('g042')!, g, NOW).temperature);
      return { w, h, read };
    };

    it('fails on a GPU above its argument, and names the GPU and its temperature', () => {
      const { w, h, read } = hot();
      expect(probePass(w, h, NOW)).toBe(false);
      expect(read(2)).toBeGreaterThan(85);
      expect(h.sup.failed).toEqual({
        ssh_check_gpu_nvidia: `GPU temperature too high (GPU 2: ${read(2)}C, threshold 85C)`,
      });
    });

    it('passes on a GPU at its argument, and fails a degree above', () => {
      const at = hot(String(hot().read(2)));
      expect(probePass(at.w, at.h, NOW)).toBe(true);
      const above = hot(String(hot().read(2) - 1));
      expect(probePass(above.w, above.h, NOW)).toBe(false);
    });

    it('names every GPU above its argument', () => {
      const { w, h, read } = hot('50');
      probePass(w, h, NOW);
      expect(h.sup.failed.ssh_check_gpu_nvidia).toBe(
        `GPU temperature too high (GPU 0: ${read(0)}C, GPU 1: ${read(1)}C, ` +
          `GPU 2: ${read(2)}C, GPU 3: ${read(3)}C, threshold 50C)`
      );
    });

    it('names the Xid of a hot GPU and not its heat, which the pack checks after', () => {
      const { w, h } = hot();
      h.xid[2] = 79;
      probePass(w, h, NOW);
      expect(h.sup.failed).toEqual({
        ssh_check_gpu_nvidia:
          'Xid GPU errors detected in dmesg\n' +
          'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.',
      });
    });

    it('fails on an Xid of a cool GPU', () => {
      const { w, h } = hot();
      h.heat = 0;
      h.xid[0] = 79;
      expect(probePass(w, h, NOW)).toBe(false);
      expect(h.sup.failed.ssh_check_gpu_nvidia).toContain('NVRM: Xid (PCI:0000:41:00): 79');
    });

    it('passes on an Xid while the host boots, when its kernel log is new', () => {
      const { w, h } = hot();
      h.xid[2] = 79;
      h.upAt = NOW + 1000;
      expect(probePass(w, h, NOW)).toBe(true);
    });

    it('passes while the host boots, when its GPUs have no reading', () => {
      const { w, h } = hot();
      h.upAt = NOW + 1000;
      expect(probePass(w, h, NOW)).toBe(true);
    });
  });

  it('acknowledging an error still present writes a new Error on the next pass', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    h.faults = { ssh_check_services: 'slurmd inactive (failed)' };
    probePass(w, h, NOW);
    ack(w, ['c001'], 'looking at it', 'jdoe');
    expect(h.sup.latched).toBe(false);
    probePass(w, h, NOW + 1000);
    expect(h.sup.latched).toBe(true);
    expect(kinds(w, 'c001')).toEqual(['Error', 'Acknowledge', 'Error']);
  });

  it('a host that is off fails the gate and skips every via-SSH check, drift included, not bmc', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g001');
    h.power = { state: 'off', detail: '' };
    probePass(w, h, NOW);
    const names = h.checks.probes.map((p) => p.id);
    expect(h.checks.probes.filter((p) => p.viaSsh).map((p) => p.id)).toContain('drift');
    expect(Object.keys(h.sup.failed)).toEqual([
      'ssh',
      ...h.checks.probes.filter((p) => p.viaSsh && p.id !== 'drift').map((p) => p.id),
      'drift',
    ]);
    expect(h.sup.failed).not.toHaveProperty('check_bmc');
    expect(names).toContain('check_bmc');

    h.power = { state: 'bmc', detail: NO_BMC };
    probePass(w, h, NOW + 1000);
    expect(Object.keys(h.sup.failed)).toEqual(['check_bmc']);
  });

  it('a host that lost its power fails the gate, every via-SSH check and bmc', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c129');
    h.power = { state: 'bmc', detail: NO_BMC, lost: true };
    probePass(w, h, NOW);
    expect(Object.keys(h.sup.failed)).toEqual([
      'ssh',
      'check_bmc',
      'ssh_check_disk_smart',
      'ssh_check_dmesg_errors',
      'ssh_check_fs_usage',
      'ssh_check_ib_errors',
      'ssh_check_mce_errors',
      'ssh_check_ram_ecc_errors',
      'ssh_check_services',
      'drift',
    ]);
    expect(h.sup.failed.ssh_check_dmesg_errors).toBe('Skipped: SSH connection to the host failed');
  });
});

describe('a probe on a Prometheus query', () => {
  const ID = 'check_prometheus@node_temperature';
  const DOWN = 'Prometheus did not answer (http://mg1:9090, timeout after 10 s)';
  const gpuHosts = (w: World) => w.hosts.filter((h) => h.group.gpus > 0);
  // The same probe of g001, with another threshold.
  const above = (w: World, threshold: number) => {
    const h = host(w, 'g001');
    const merged = structuredClone(h.checks.merged);
    const setting = merged.probes[ID];
    setting.value = String(setting.value).replace(/ 95$/, ` ${threshold}`);
    h.checks = { merged, probes: passOf(merged) };
    return h;
  };

  it('is on the GPU nodes alone, and passes on each of them', () => {
    const w = createWorld(NOW);
    for (const h of w.hosts) {
      expect(ID in h.checks.merged.probes, h.inv.name).toBe(h.group.gpus > 0);
    }
    for (const h of gpuHosts(w)) {
      probePass(w, h, NOW);
      expect(h.sup, h.inv.name).toMatchObject({ failed: {}, notChecked: {}, latched: false });
    }
  });

  it('passes at its threshold', () => {
    const w = createWorld(NOW);
    const read = demoValues(w, NODE_TEMPERATURE, NOW, [host(w, 'g001')]).get('g001')!;
    const h = above(w, Math.max(...read));
    expect(probePass(w, h, NOW)).toBe(true);
    expect(h.sup).toMatchObject({ failed: {}, notChecked: {} });
  });

  it('above its threshold, latches one error and drains the node, by its whole name', () => {
    const w = createWorld(NOW);
    const h = above(w, 20);
    expect(probePass(w, h, NOW)).toBe(false);
    probePass(w, h, NOW + 1000);
    expect(h.sup.failed).toEqual({
      [ID]: expect.stringMatching(/^Value too high \(\d\d(\.\d)?, threshold 20\)$/) as string,
    });
    advance(w, NOW + 1600);
    expect(h.slurm).toMatchObject({ drain: true, reason: `supervision: ${ID}` });
    expect(kinds(w, 'g001')).toEqual(['Error', 'Action']);
    expect(w.events.find((e) => e.kind === 'Error')).toMatchObject({ text: `Failed: ${ID}` });
  });

  it('Prometheus stopped, is not checked on the 64 GPU nodes: no event, no drain, still OK', () => {
    const w = createWorld(NOW);
    const [latched, ...others] = gpuHosts(w).filter((h) => h.sup.maintenance === null);
    latched.faults = { ssh_check_dmesg_errors: 'EXT4-fs error' };
    probePass(w, latched, NOW);
    advance(w, NOW + 1600);
    latched.faults = {};
    const events = w.events.length;
    const drained = () => others.filter((h) => h.slurm!.drain).length;
    expect(gpuHosts(w)).toHaveLength(64);

    stopPrometheus(w, true);
    for (const h of gpuHosts(w)) expect(probePass(w, h, w.now), h.inv.name).toBe(true);
    advance(w, w.now + 5000);
    for (const h of gpuHosts(w)) {
      expect(h.sup, h.inv.name).toMatchObject({ failed: {}, notChecked: { [ID]: DOWN } });
    }
    expect(w.events).toHaveLength(events);
    expect(drained()).toBe(0);
    expect(others.every((h) => supervisionState(h) === 'ok')).toBe(true);
    expect(latched.sup.latched).toBe(true);
    expect(supervisionState(latched)).toBe('error');

    stopPrometheus(w, false);
    for (const h of gpuHosts(w)) {
      probePass(w, h, w.now);
      expect(h.sup, h.inv.name).toMatchObject({ failed: {}, notChecked: {} });
    }
  });

  describe('not checked, keeps what the last pass that could check it found', () => {
    const last = (w: World) => host(w, 'g001').sup.lastChecked;

    it('a failure in maintenance, which no event says', () => {
      const w = createWorld(NOW);
      const h = above(w, 20);
      h.sup.maintenance = { since: NOW, by: 'jdoe', reason: 'x' };
      probePass(w, h, NOW);
      expect(kinds(w, 'g001')).toEqual([]);
      expect(last(w)).toEqual({});
      stopPrometheus(w, true);
      probePass(w, h, NOW + 1000);
      expect(last(w)).toEqual({ [ID]: { error: true, at: NOW } });
      probePass(w, h, NOW + 2000);
      expect(last(w)).toEqual({ [ID]: { error: true, at: NOW } });
    });

    it('a failure beside the latched error of another probe, which no event says', () => {
      const w = createWorld(NOW);
      host(w, 'g001').faults = { ssh_check_dmesg_errors: 'EXT4-fs error' };
      probePass(w, host(w, 'g001'), NOW);
      const h = above(w, 20);
      probePass(w, h, NOW + 1000);
      stopPrometheus(w, true);
      probePass(w, h, NOW + 2000);
      expect(w.events.filter((e) => e.host === 'g001' && e.text.includes(ID))).toEqual([]);
      expect(last(w)).toEqual({ [ID]: { error: true, at: NOW + 1000 } });
    });

    it('a pass, until it is checked again', () => {
      const w = createWorld(NOW);
      const h = host(w, 'g001');
      probePass(w, h, NOW);
      stopPrometheus(w, true);
      probePass(w, h, NOW + 1000);
      expect(last(w)).toEqual({ [ID]: { error: false, at: NOW } });
      stopPrometheus(w, false);
      probePass(w, h, NOW + 2000);
      expect(last(w)).toEqual({});
    });

    it('nothing on a host never probed before', () => {
      const w = createWorld(NOW);
      const h = host(w, 'g001');
      h.sup.probed = false;
      stopPrometheus(w, true);
      probePass(w, h, NOW);
      probePass(w, h, NOW + 1000);
      expect(h.sup.notChecked).toHaveProperty(ID);
      expect(last(w)).toEqual({});
    });
  });

  it('is not checked while the node boots', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g013');
    h.sup.maintenance = null;
    h.upAt = NOW + 1000;
    expect(probePass(w, h, NOW)).toBe(true);
    expect(h.sup.notChecked).toEqual({ [ID]: 'No value for g013 in Prometheus' });
    h.upAt = NOW;
    probePass(w, h, NOW);
    expect(h.sup.notChecked).toEqual({});
  });

  it('is not checked on a node without power, whose SSH gate fails: it runs on the management host', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g001');
    h.power = { state: 'off', detail: '' };
    expect(probePass(w, h, NOW)).toBe(false);
    expect(h.sup.notChecked).toEqual({ [ID]: 'No value for g001 in Prometheus' });
    expect(Object.keys(h.sup.failed)).toContain('ssh');
    expect(h.sup.failed).not.toHaveProperty(ID);
    expect(w.events[0].text).not.toContain(ID);
    expect(supervisionState(h)).toBe('error');
  });

  it('leaves a host with no other probe unknown', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g001');
    h.checks = { ...h.checks, probes: h.checks.probes.filter(({ id }) => id === ID) };
    stopPrometheus(w, true);
    probePass(w, h, NOW);
    expect(supervisionState(h)).toBe('unknown');
    h.sup.maintenance = { since: NOW, by: 'jdoe', reason: 'x' };
    expect(supervisionState(h)).toBe('maintenance');
  });

  it('is counted by Probe now, and the job is not failed for it', () => {
    const w = createWorld(NOW);
    const detail = (name: string) => {
      const job = probe(w, [name], 'jdoe');
      advance(w, w.now + 2600);
      return [job.state, job.results[name].detail];
    };
    expect(detail('g001')).toEqual(['success', 'every probe passed']);
    stopPrometheus(w, true);
    expect(detail('g001')).toEqual(['success', '10 of 11 passed, 1 not checked']);
    expect(detail('c001')).toEqual(['success', 'every probe passed']);
    host(w, 'g001').faults = { drift: 'kernel differs' };
    expect(detail('g001')).toEqual(['failed', 'failed: drift']);
  });
});

describe('on_fail', () => {
  it('leaves a Slurm node whose groups set no command', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    h.checks = { ...h.checks, merged: { ...h.checks.merged, actions: {} } };
    h.faults = { ssh_check_dmesg_errors: 'EXT4-fs error' };
    probePass(w, h, NOW);
    advance(w, NOW + 1600);
    expect(h.slurm).toMatchObject({ drain: false });
    expect(kinds(w, 'c001')).toEqual(['Error']);
  });

  const failing = (w: World, name: string, faults: Record<string, string>) => {
    const h = host(w, name);
    h.faults = faults;
    probePass(w, h, w.now);
    return h;
  };

  it('drains a Slurm node 1.6 s after the first error, with reason "supervision: <ids>"', () => {
    const w = createWorld(NOW);
    const h = failing(w, 'g001', { ssh_check_gpu_nvidia: 'GPU 2: 91 C', drift: 'kernel differs' });
    advance(w, NOW + 1599);
    expect(h.slurm!.drain).toBe(false);
    advance(w, NOW + 1600);
    expect(h.slurm).toMatchObject({
      drain: true,
      reason: 'supervision: ssh_check_gpu_nvidia,drift',
    });
    expect(w.events[0]).toMatchObject({
      ts: NOW + 1600,
      host: 'g001',
      kind: 'Action',
      user: 'supervision',
    });
    expect(snapshot(w).hosts.find((x) => x.name === 'g001')?.slurm).toBe('drain');
  });

  it('on_fail drains c017 with "supervision: ssh_check_dmesg_errors"', () => {
    const w = createWorld(NOW);
    expect(host(w, 'c017').slurm).toMatchObject({
      drain: true,
      reason: 'supervision: ssh_check_dmesg_errors',
    });
    expect(
      w.events.some(
        (e) => e.host === 'c017' && e.kind === 'Action' && e.text === 'on_fail exited with code 0'
      )
    ).toBe(true);
  });

  it('does nothing for a host that is not a Slurm node', () => {
    const w = createWorld(NOW);
    failing(w, 'io01', { ssh_check_disk_smart: 'FAILED' });
    advance(w, NOW + 5000);
    expect(kinds(w, 'io01')).toEqual(['Error']);
  });

  it('does nothing for a host that went into maintenance before it ran', () => {
    const w = createWorld(NOW);
    const h = failing(w, 'c001', { ssh_check_services: 'down' });
    maintStart(w, ['c001'], 'DIMM swap', 'jdoe');
    advance(w, NOW + 5000);
    expect(h.slurm!.drain).toBe(false);
    expect(kinds(w, 'c001')).toEqual(['Error', 'MaintenanceStart']);
  });

  it('overwrites the reason of a drain a user made, and writes its Action event', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    Object.assign(h.slurm!, { drain: true, reason: '[jdoe] IB flapping' });
    failing(w, 'c001', { ssh_check_services: 'down' });
    advance(w, NOW + 5000);
    expect(h.slurm!.reason).toBe('supervision: ssh_check_services');
    expect(kinds(w, 'c001')).toEqual(['Error', 'Action']);
  });
});

describe('maintenance', () => {
  it('a host in maintenance is skipped by the loop and gets no event or action', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    maintStart(w, ['c001'], 'DIMM swap', 'jdoe');
    h.faults = { ssh_check_services: 'down' };
    const last = h.sup.last;
    h.sup.last = NOW - 3 * 1800e3;
    for (let t = 1; t <= 5; t++) tick(w, NOW + t * 1000, STEPS);
    expect(h.sup.last).toBe(NOW - 3 * 1800e3);
    expect(last).toBeLessThan(NOW);
    expect(h.sup.latched).toBe(false);
    expect(kinds(w, 'c001')).toEqual(['MaintenanceStart']);
    expect(h.slurm!.drain).toBe(false);
  });

  it('the loop probes a host whose last probe is a refresh old, then waits a refresh', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    h.sup.last = NOW - 1800e3 + 1500;
    tick(w, NOW + 1000, STEPS);
    expect(h.sup.last).toBe(NOW - 1800e3 + 1500);
    tick(w, NOW + 2000, STEPS);
    expect(h.sup.last).toBe(NOW + 2000);
    tick(w, NOW + 3000, STEPS);
    expect(h.sup.last).toBe(NOW + 2000);
  });

  it('the loop leaves a host never probed alone', () => {
    const w = createWorld(NOW);
    for (let t = 1; t <= 5; t++) tick(w, NOW + t * 1000, STEPS);
    expect(host(w, 'c301').sup.probed).toBe(false);
  });

  it('an on-demand probe still runs in maintenance, with no event and no action', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    maintStart(w, ['c001'], 'DIMM swap', 'jdoe');
    h.faults = { ssh_check_services: 'down' };
    const job = probe(w, ['c001'], 'jdoe');
    advance(w, NOW + 2599);
    expect(job.state).toBe('running');
    advance(w, NOW + 2600);
    expect(job).toMatchObject({ state: 'failed', ended: NOW + 2600, done: 1 });
    expect(job.results.c001).toEqual({ ok: false, detail: 'failed: ssh_check_services' });
    expect(h.sup.failed).toHaveProperty('ssh_check_services');
    expect(h.sup.last).toBe(NOW + 2600);
    expect(h.sup.latched).toBe(false);
    advance(w, NOW + 10_000);
    expect(kinds(w, 'c001')).toEqual(['MaintenanceStart']);
    expect(h.slurm!.drain).toBe(false);
  });

  it('starts and stops maintenance, with an event by the user', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    maintStart(w, ['c001', 'c002'], '  rack move  ', 'jdoe');
    expect(h.sup.maintenance).toEqual({ since: NOW, by: 'jdoe', reason: 'rack move' });
    expect(snapshot(w).hosts.find((x) => x.name === 'c002')?.packs.supervision).toBe('maintenance');
    maintStop(w, ['c001'], 'done', 'mlefevre');
    expect(h.sup.maintenance).toBeNull();
    expect(w.events[0]).toMatchObject({
      host: 'c001',
      kind: 'MaintenanceEnd',
      text: 'done',
      user: 'mlefevre',
    });
  });

  it('refuses what the pack refuses, per host, and fails the job', () => {
    const w = createWorld(NOW);
    ack(w, ['c001'], 'nothing here', 'jdoe');
    expect(w.actions[0]).toMatchObject({ state: 'failed' });
    expect(w.actions[0].results.c001).toEqual({
      ok: false,
      detail: 'c001 is not in error, nothing to acknowledge',
    });
    expect(w.events).toHaveLength(createWorld(NOW).events.length);

    maintStop(w, ['c001'], 'nope', 'jdoe');
    expect(w.actions[0].results.c001.detail).toBe('c001 is not in maintenance');
    maintStart(w, ['c211'], 'again', 'jdoe');
    expect(w.actions[0].results.c211.detail).toMatch(/^c211 is already in maintenance \(since /);
    expect(host(w, 'c211').sup.maintenance?.reason).toBe('DIMM B2 swap');
    expect(w.journal.map((l) => /result="(\w+)"/.exec(l.line)?.[1])).toEqual([
      'failed',
      'failed',
      'failed',
    ]);
  });
});

describe('actions', () => {
  it('ack lets a latched error go, starts a job and writes an AUDIT line', () => {
    const w = createWorld(NOW);
    ack(w, ['c017'], 'disk replaced', 'jdoe');
    expect(host(w, 'c017').sup.latched).toBe(false);
    const job = w.actions[0];
    expect(job).toMatchObject({
      pack: 'supervision',
      action: 'acknowledge',
      hosts: ['c017'],
      by: 'jdoe',
      reason: 'disk replaced',
      state: 'success',
      started: NOW,
      ended: NOW,
      done: 1,
    });
    expect(w.journal[0].line).toBe(
      'AUDIT user="jdoe" pack="supervision" action="acknowledge" hosts="c017" result="ok" job="" message="c017 acknowledged (disk replaced)"'
    );
  });

  // lib/common.py of the pack, through result() of its API: the message, then the reason in
  // parentheses. job is the X-BlueBanquise-Job header, which BBUI does not send. The simulated
  // server runs in UTC: now() writes +00:00.
  it('writes the AUDIT lines of the pack, word for word, refusals included', () => {
    const w = createWorld(NOW);
    maintStart(w, ['c001'], 'DIMM swap', 'jdoe');
    maintStart(w, ['c001'], 'again', 'mlefevre');
    maintStop(w, ['c001'], 'done', 'jdoe');
    maintStop(w, ['c001'], 'again', 'jdoe');
    ack(w, ['c017'], 'disk replaced', 'jdoe');
    ack(w, ['c017'], 'again', 'jdoe');
    const line = (user: string, action: string, h: string, result: string, message: string) =>
      `AUDIT user="${user}" pack="supervision" action="${action}" hosts="${h}" result="${result}" job="" message="${message}"`;
    expect(w.journal.map((l) => l.line).reverse()).toEqual([
      line('jdoe', 'maintenance.start', 'c001', 'ok', 'c001 is now in maintenance (DIMM swap)'),
      line(
        'mlefevre',
        'maintenance.start',
        'c001',
        'failed',
        'c001 is already in maintenance (since 2026-12-11T09:00:00+00:00, by jdoe) (again)'
      ),
      line('jdoe', 'maintenance.stop', 'c001', 'ok', 'c001 is no longer in maintenance (done)'),
      line('jdoe', 'maintenance.stop', 'c001', 'failed', 'c001 is not in maintenance (again)'),
      line('jdoe', 'acknowledge', 'c017', 'ok', 'c017 acknowledged (disk replaced)'),
      line(
        'jdoe',
        'acknowledge',
        'c017',
        'failed',
        'c017 is not in error, nothing to acknowledge (again)'
      ),
    ]);
  });

  it('what a screen reads went through the wire: events, jobs and AUDIT lines', () => {
    const w = createWorld(NOW);
    ack(w, ['c017'], 'disk replaced', 'jdoe');
    const { events, actions } = snapshot(w);
    expect(events.slice(0, 4).map((e) => `${e.kind}:${e.text}`)).toEqual(
      expect.arrayContaining([
        'Acknowledge:disk replaced',
        'AUDIT:acknowledge: c017 acknowledged (disk replaced)',
      ])
    );
    expect(actions[0].action).toBe('acknowledge');
    expect(actions).toHaveLength(4);
  });

  it('a probe job writes its AUDIT line when it starts, with the job id', () => {
    const w = createWorld(NOW);
    const job = probe(w, ['c001', 'c002', 'c003', 'c004', 'c005'], 'jdoe');
    // request_probe of the pack names the job with uuid.uuid4.
    expect(job.id).toMatch(UUID4);
    expect(w.journal[0].line).toContain(
      `action="probe" hosts="c[001-005]" result="ok" job="" message="Probe requested, job ${job.id}"`
    );
    advance(w, NOW + 90);
    expect(job).toMatchObject({ state: 'running', done: 4 });
    advance(w, NOW + 180);
    expect(job).toMatchObject({ state: 'success', done: 5 });
  });

  it('each job draws six numbers of the world: what the world draws next stays the same', () => {
    const w = createWorld(NOW);
    const same = createWorld(NOW);
    ack(w, ['c017'], 'disk replaced', 'jdoe');
    maintStart(w, ['c001'], 'DIMM swap', 'jdoe');
    probe(w, ['c002'], 'jdoe');
    for (let i = 0; i < 3 * 6; i++) same.rand();
    expect(w.rand()).toBe(same.rand());
  });

  it('ack with a multi-line reason throws and changes nothing', () => {
    const w = createWorld(NOW);
    const before = JSON.stringify([w.events, w.actions, w.journal, w.hosts.map((h) => h.sup)]);
    const nextEvent = w.nextEvent;
    expect(() => ack(w, ['c017'], 'one\ntwo', 'jdoe')).toThrow(/one line/i);
    expect(() => maintStart(w, ['c017'], 'tab\there', 'jdoe')).toThrow(/control character/i);
    expect(() => maintStart(w, ['c001'], '', 'jdoe')).toThrow(/reason is required/i);
    expect(() => maintStop(w, ['c211'], 'x'.repeat(1001), 'jdoe')).toThrow(/at most 1000/i);
    expect(JSON.stringify([w.events, w.actions, w.journal, w.hosts.map((h) => h.sup)])).toBe(
      before
    );
    expect(w.nextEvent).toBe(nextEvent);
    expect(w.timers).toHaveLength(createWorld(NOW).timers.length);
  });

  it('refuses an unknown host, an empty set and a missing user, whole, before any change', () => {
    const w = createWorld(NOW);
    const before = JSON.stringify([w.events, w.actions, w.journal, w.hosts.map((h) => h.sup)]);
    expect(() => ack(w, ['c017', 'zz9'], 'x', 'jdoe')).toThrow(/zz9/);
    expect(() => ack(w, [], 'x', 'jdoe')).toThrow(/host/i);
    expect(() => ack(w, ['c017'], 'x', ' ')).toThrow(/user/i);
    expect(() => probe(w, ['zz9'], 'jdoe')).toThrow(/zz9/);
    expect(() => maintStart(w, ['zz9'], 'x', 'jdoe')).toThrow(/zz9/);
    expect(JSON.stringify([w.events, w.actions, w.journal, w.hosts.map((h) => h.sup)])).toBe(
      before
    );
  });
});
