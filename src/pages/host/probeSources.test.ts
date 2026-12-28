import { describe, expect, it } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import type { ProbeConfig } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { groupBlocks } from './probeSources';

const configOf = (name: string) =>
  wholeDetail(createSimulatorSource().hostDetail(name)).supervision.config;

describe('groupBlocks', () => {
  it('gives each group of g042 its own settings, in merge order', () => {
    const blocks = groupBlocks(configOf('g042'));
    expect(blocks.map(({ name, kind, hosts }) => [name, kind, hosts])).toEqual([
      ['fn_gpu', 'function', 64],
      ['hw_dell_xe8640', 'hardware', 64],
      ['os_rocky9', 'os', 488],
      ['rack_g03', 'custom', 16],
    ]);
    expect(blocks[0].lines.map((l) => l.name)).toEqual([
      'check_prometheus@node_temperature',
      'ssh_check_dmesg_errors',
      'ssh_check_fs_usage',
      'ssh_check_gpu_nvidia',
      'ssh_check_ib_errors',
      'ssh_check_services',
      'drift_check',
      'on_fail',
    ]);
    expect(blocks[2].lines).toEqual([
      { key: 'ssh.username', name: 'ssh.username', value: 'root', wonBy: null, overrides: [] },
    ]);
  });

  it('puts an overridden value under both groups, the loser and the winner', () => {
    const [gpu, , , rack] = groupBlocks(configOf('g042'));
    expect(gpu.lines.find((l) => l.name === 'ssh_check_fs_usage')).toMatchObject({
      value: '/ 90',
      wonBy: 'rack_g03',
      overrides: [],
    });
    expect(rack.lines).toEqual([
      {
        key: 'probes.ssh_check_fs_usage',
        name: 'ssh_check_fs_usage',
        value: '/ 95',
        wonBy: null,
        overrides: ['fn_gpu'],
      },
    ]);
  });

  it('lights the checks a group wins, the drift check among them', () => {
    const [gpu, hw, os, rack] = groupBlocks(configOf('g042'));
    expect(gpu.checks).toEqual([
      'check_prometheus@node_temperature',
      'ssh_check_dmesg_errors',
      'ssh_check_gpu_nvidia',
      'ssh_check_ib_errors',
      'ssh_check_services',
      'drift',
    ]);
    expect(hw.checks).toContain('check_bmc');
    expect(os.checks).toEqual([]);
    expect(rack.checks).toEqual(['ssh_check_fs_usage']);
  });

  const group = (name: string) => ({ name, kind: 'custom' as const, hosts: 1 });
  const three: ProbeConfig = {
    groups: [group('a'), group('b'), group('c')],
    probes: [
      {
        id: 'ssh_x',
        args: {
          value: '3',
          group: 'c',
          overrides: [
            { group: 'a', value: '1' },
            { group: 'b', value: '2' },
          ],
        },
      },
    ],
    gate: true,
    driftCheck: { value: false, group: 'b', overrides: [{ group: 'a', value: true }] },
    onFail: { value: 'new', group: 'c', overrides: [{ group: 'a', value: 'old' }] },
    sshUser: { value: 'bluebanquise', group: null, overrides: [] },
  };

  it('names the final winner on each value that lost', () => {
    const [a, b, c] = groupBlocks(three);
    expect(a.lines.map((l) => [l.key, l.value, l.wonBy])).toEqual([
      ['probes.ssh_x', '1', 'c'],
      ['drift_check', 'true', 'b'],
      ['actions.on_fail', 'old', 'c'],
    ]);
    expect(b.lines[0]).toMatchObject({ value: '2', wonBy: 'c', overrides: [] });
    expect(c.lines[0]).toMatchObject({ value: '3', wonBy: null, overrides: ['a', 'b'] });
  });

  it('lights no drift row for a group that turns the drift check off', () => {
    expect(groupBlocks(three).map((b) => b.checks)).toEqual([[], [], ['ssh_x']]);
  });
});
