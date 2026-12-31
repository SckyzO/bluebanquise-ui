import { describe, expect, it } from 'vitest';
import { NODE_TEMPERATURE } from '../data/promql';
import type { SupervisionProbeResult } from '../data/wire';
import { startProbeTest, TestRefused } from './probeTest';
import { serialize } from './serialize';
import type { ClusterSize } from './site';
import { maintStart, probePass } from './supervision';
import { advance, createWorld, host, stopPrometheus, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const TEMPERATURE = `'${NODE_TEMPERATURE}'`;

/** The result of the test, once the world has gone on for long enough. */
function test(w: World, name: string, probe: string, args = ''): SupervisionProbeResult {
  let result: SupervisionProbeResult | undefined;
  startProbeTest(w, name, { probe, args }, (r) => (result = r));
  expect(result).toBeUndefined();
  advance(w, w.now + 10_000);
  return result!;
}

const refusal = (w: World, name: string, probe: string, args = ''): unknown => {
  try {
    startProbeTest(w, name, { probe, args }, () => {});
  } catch (e) {
    return e;
  }
  return null;
};

/** What the first line that is no step says. */
const said = ({ stdout, stderr }: SupervisionProbeResult) => stderr || stdout;

describe('startProbeTest', () => {
  it('gives the output of a probe that fails, with its exit code and what it took', () => {
    const w = createWorld(NOW);
    expect(test(w, 'c017', 'ssh_check_dmesg_errors', 'err+')).toEqual({
      args: 'err+',
      exit_code: 2,
      error: true,
      duration: 0.6,
      stdout: expect.stringMatching(
        /^Checking dmesg for messages with level: err\+\nCRITICAL: dmesg contains entries at level 'err\+'\n---- dmesg output start ----\nEXT4-fs error .*\n---- dmesg output end ----$/
      ),
      stderr: '',
    });
  });

  it('gives the output of one that passes', () => {
    const w = createWorld(NOW);
    expect(test(w, 'c001', 'ssh_check_fs_mount', '/scratch 10.20.5.1@o2ib:/scratch')).toMatchObject(
      {
        exit_code: 0,
        error: false,
        stdout: 'OK: /scratch is mounted from 10.20.5.1@o2ib:/scratch',
      }
    );
  });

  // The arguments are the point of a test: those of the host would say what its last pass did.
  it.each([
    ['c017', 'ssh_check_dmesg_errors', 'emerg', 0, "no entry at level 'emerg'"],
    ['c017', 'ssh_check_dmesg_errors', 'loud', 2, "unknown level 'loud'"],
    ['c001', 'ssh_check_dmesg_errors', '', 0, "no entry at level 'err'"],
    ['c001', 'ssh_check_fs_usage', '/ 90', 0, '/ is'],
    ['c001', 'ssh_check_fs_usage', '/ 1', 2, 'threshold 1%'],
    ['c001', 'ssh_check_fs_usage', '', 2, 'Usage: ssh_check_fs_usage /path 80'],
    ['c001', 'ssh_check_fs_mount', '/data nfs:/data', 2, '/data is NOT mounted'],
    ['c001', 'ssh_check_fs_mount', '/scratch nfs:/x', 2, 'not from nfs:/x'],
    ['c003', 'ssh_check_fs_mount', '/scratch 10.20.5.1@o2ib:/scratch', 2, 'is NOT mounted'],
    ['c145', 'ssh_check_services', 'sshd', 0, 'sshd active'],
    ['c145', 'ssh_check_services', 'sshd,slurmd', 2, 'slurmd inactive (failed)'],
    ['c001', 'ssh_check_services', 'sshd,httpd', 2, 'httpd inactive (dead)'],
    ['g001', 'ssh_check_gpu_nvidia', '20', 2, 'threshold 20C'],
    ['g001', 'ssh_check_gpu_nvidia', '', 0, 'threshold 85C'],
    // A script reads its first word, and has none in blanks.
    ['g001', 'ssh_check_gpu_nvidia', '20 x', 2, 'threshold 20C'],
    ['g001', 'ssh_check_gpu_nvidia', '  ', 0, 'threshold 85C'],
    // What holds /scratch once it is lost.
    ['c003', 'ssh_check_fs_usage', '/scratch 60', 0, '/scratch is 32% full'],
    ['c004', 'ssh_check_fs_usage', '/scratch 60', 2, '/scratch is 63% full'],
    ['c001', 'ssh_check_gpu_nvidia', '85', 2, 'nvidia-smi'],
    ['g001', 'check_prometheus', `${TEMPERATURE} above 20`, 2, 'Value too high'],
    ['g001', 'check_prometheus', `${TEMPERATURE} above 95`, 0, 'threshold 95'],
    ['g001', 'check_prometheus', `${TEMPERATURE} below 200`, 2, 'Value too low'],
    ['g001', 'check_prometheus', 'node_load1 above', 2, 'Usage: check_prometheus'],
    ['g001', 'check_prometheus', `'rate(x[5m])' above 1`, 3, 'refused'],
  ])('%s, %s %s: exit code %i', (name, probe, args, code, text) => {
    const result = test(createWorld(NOW), name, probe, args);
    expect(result).toMatchObject({ exit_code: code, error: code === 2, args });
    expect(said(result)).toContain(text);
  });

  it('says that a probe on a query was not checked while Prometheus is stopped, after 10 s', () => {
    const w = createWorld(NOW);
    stopPrometheus(w, true);
    const result = test(w, 'g001', 'check_prometheus', `${TEMPERATURE} above 95`);
    expect(result).toMatchObject({ exit_code: 3, error: false, duration: 10 });
    expect(said(result)).toContain('Prometheus did not answer');
  });

  it('gives no exit code for a host that SSH does not reach, but for a probe that needs no SSH', () => {
    const w = createWorld(NOW);
    host(w, 'g001').power = { state: 'off', detail: '' };
    expect(test(w, 'g001', 'ssh_check_mce_errors')).toMatchObject({
      exit_code: null,
      error: true,
      stderr: 'SSH connection to the host failed',
    });
    expect(test(w, 'g001', 'check_bmc').exit_code).toBe(0);
  });

  it('reads how full / is in the fault of the host', () => {
    const w = createWorld(NOW);
    host(w, 'c001').faults.ssh_check_fs_usage = '/ is 97% full';
    expect(test(w, 'c001', 'ssh_check_fs_usage', '/ 90').stdout).toContain('/ is 97% full');
    expect(test(w, 'c001', 'ssh_check_fs_usage', '/ 98').exit_code).toBe(0);
  });

  // The two read the same host: a test with the arguments of the host cannot say something else.
  it.each<ClusterSize>(['small', 'medium'])(
    'finds what a pass finds, on every host of the %s cluster',
    (size) => {
      const w = createWorld(NOW, undefined, size);
      const others: string[] = [];
      for (const h of w.hosts) {
        const probes = h.checks.probes.filter(({ id }) => id !== 'ssh' && id !== 'drift');
        const found = new Map<string, boolean>();
        for (const { id, args } of probes) {
          const probe = id.replace(/@.*/, '');
          startProbeTest(w, h.inv.name, { probe, args }, (r) => found.set(id, r.error));
        }
        advance(w, w.now + 10_000);
        probePass(w, h, w.now, () => {});
        for (const { id } of probes) {
          if (found.get(id) !== id in h.sup.failed) others.push(`${h.inv.name} ${id}`);
        }
      }
      expect(others).toEqual([]);
    },
    30_000
  );

  it('leaves no trace: the world is as one with no test, in error and in maintenance too', () => {
    const w = createWorld(NOW);
    const same = createWorld(NOW);
    for (const each of [w, same]) maintStart(each, ['c002'], 'Change a disk', 'jdoe');
    for (const name of ['c001', 'c002', 'c017']) {
      startProbeTest(w, name, { probe: 'ssh_check_fs_usage', args: '/ 1' }, () => {});
    }
    startProbeTest(w, 'c017', { probe: 'ssh_check_dmesg_errors', args: 'crit' }, () => {});
    for (const each of [w, same]) advance(each, each.now + 10_000);
    expect(serialize(w, w.now)).toEqual(serialize(same, same.now));
    expect(w.actions).toEqual(same.actions);
    expect(w.journal).toEqual(same.journal);
    expect(w.events).toEqual(same.events);
    expect(w.hosts.map((h) => h.sup)).toEqual(same.hosts.map((h) => h.sup));
    // It draws nothing: what the world does next is the same.
    expect(w.rand()).toBe(same.rand());
  });

  it.each([
    ['ssh_check_site_health', ''],
    ['../x', ''],
    ['', ''],
    ['ssh_gather', ''],
    ['check_prometheus@node_temperature', `${TEMPERATURE} above 95`],
  ])('refuses %j, which is no script of the site', (probe, args) => {
    const e = refusal(createWorld(NOW), 'g001', probe, args);
    expect(e).toBeInstanceOf(TestRefused);
    expect(e).toMatchObject({ status: 400, message: `No probe script is named "${probe}"` });
  });

  it.each(['/é 90', '/\n90'])('refuses %j to a probe that runs on the host', (args) => {
    expect(refusal(createWorld(NOW), 'c001', 'ssh_check_fs_usage', args)).toMatchObject({
      status: 400,
      message: 'Only letters, digits and / . , : @ + - _ = %.',
    });
  });

  it('refuses the BMC of a host whose configuration has no access to it', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    h.checks = { ...h.checks, probes: h.checks.probes.filter((p) => p.id !== 'check_bmc') };
    expect(refusal(w, 'c001', 'check_bmc')).toMatchObject({
      status: 409,
      message: 'The configuration of c001 has no access to its BMC',
    });
  });

  it('throws for an unknown host', () => {
    expect(refusal(createWorld(NOW), 'nope', 'check_bmc')).toBeInstanceOf(Error);
  });

  it('says that no GPU gives its temperature while the host boots', () => {
    const w = createWorld(NOW);
    host(w, 'g001').upAt = w.now + 60_000;
    expect(test(w, 'g001', 'ssh_check_gpu_nvidia', '85')).toMatchObject({
      exit_code: 0,
      stdout: 'OK: 4 GPUs, no temperature yet, threshold 85C',
    });
  });

  it('mounts /scratch again on c003 once it has booted', () => {
    const w = createWorld(NOW);
    host(w, 'c003').upAt = w.now + 1000;
    advance(w, w.now + 2000);
    expect(test(w, 'c003', 'ssh_check_fs_mount', '/scratch 10.20.5.1@o2ib:/scratch').error).toBe(
      false
    );
  });
});
