import { describe, expect, it } from 'vitest';
import {
  allPassed,
  checkLabel,
  checkShort,
  checksOfError,
  checksOfReason,
  checkTitle,
  nothingFailed,
  notCheckedText,
  notCheckedCount,
  PACK_SCRIPTS,
  whatItChecks,
} from './checks';

const PAIRS: [id: string, short: string, label: string][] = [
  ['ssh', 'ssh', 'SSH reachable'],
  ['check_bmc', 'bmc', 'BMC answers'],
  ['ssh_check_dmesg_errors', 'dmesg', 'Kernel errors'],
  ['ssh_check_fs_usage', 'fs_usage', 'Filesystem usage'],
  ['ssh_check_fs_mount', 'fs_mount', 'Filesystem mounted'],
  ['ssh_check_services', 'services', 'Services running'],
  ['ssh_check_ib_errors', 'ib_errors', 'InfiniBand errors'],
  ['ssh_check_mce_errors', 'mce', 'Machine check errors'],
  ['ssh_check_ram_ecc_errors', 'ram_ecc', 'Memory ECC errors'],
  ['ssh_check_gpu_nvidia', 'gpu_nvidia', 'NVIDIA GPUs'],
  ['ssh_check_pcie_aer_errors', 'pcie_aer', 'PCIe errors'],
  ['ssh_check_disk_smart', 'disk_smart', 'Disk health (SMART)'],
  ['drift', 'drift', 'Matches the inventory'],
];

describe('checkLabel', () => {
  it.each(PAIRS)('labels the thirteen checks as validated: %s', (id, short, label) => {
    expect(checkLabel(id)).toBe(label);
    expect(checkShort(id)).toBe(short);
  });

  it('gives an id it does not know as written', () => {
    expect(checkLabel('ssh_check_foo')).toBe('ssh_check_foo');
  });

  it('labels the pack names and keeps the short form', () => {
    expect(checkLabel('ssh_check_dmesg_errors')).toBe('Kernel errors');
    expect(checkShort('ssh_check_dmesg_errors')).toBe('dmesg');
    expect(checkShort('ssh_check_mce_errors')).toBe('mce');
    expect(checkShort('check_bmc')).toBe('bmc');
    expect(checkShort('drift')).toBe('drift');
  });

  it('a probe the table does not know keeps its name', () => {
    expect(checkLabel('ssh_check_site_quota')).toBe('ssh_check_site_quota');
    expect(checkShort('ssh_check_site_quota')).toBe('ssh_check_site_quota');
    expect(checkShort('constructor')).toBe('constructor');
  });
});

describe('a probe given twice, or on a query', () => {
  it.each([
    ['check_prometheus@gpu_memory_temperature', 'GPU memory temperature', 'prometheus'],
    ['check_prometheus@node_temperature', 'Node temperature', 'prometheus'],
    ['ssh_check_fs_usage@var', 'Filesystem usage (var)', 'fs_usage@var'],
    ['ssh_check_site_quota@var', 'ssh_check_site_quota@var', 'ssh_check_site_quota@var'],
    // Nothing after the name says what it asks.
    ['check_prometheus', 'check_prometheus', 'check_prometheus'],
    ['check_prometheus@', 'check_prometheus@', 'check_prometheus@'],
    ['constructor@var', 'constructor@var', 'constructor@var'],
  ])('%s', (id, label, short) => {
    expect(checkLabel(id)).toBe(label);
    expect(checkShort(id)).toBe(short);
  });

  it('writes GPU, CPU, BMC, IB and SSH in capitals wherever they are, and no part of a word', () => {
    const labelOf = (name: string) => checkLabel(`check_prometheus@${name}`);
    expect(labelOf('max_gpu_temperature')).toBe('Max GPU temperature');
    expect(labelOf('cpu_load')).toBe('CPU load');
    expect(labelOf('fan_of_the_bmc')).toBe('Fan of the BMC');
    expect(labelOf('errors_ib')).toBe('Errors IB');
    expect(labelOf('ssh_sessions')).toBe('SSH sessions');
    expect(labelOf('calibration_gpus')).toBe('Calibration gpus');
  });
});

describe('nothingFailed', () => {
  const PASSED = { ok: true, notChecked: false };
  const FAILED = { ok: false, notChecked: false };
  const SKIPPED = { ok: null, notChecked: true };
  const NOT_RUN = { ok: null, notChecked: false };
  it.each([
    ['all passed', [PASSED, PASSED], true],
    ['one not checked', [PASSED, SKIPPED], true],
    ['one that failed too', [PASSED, SKIPPED, FAILED], false],
    ['none that passed', [SKIPPED, SKIPPED], false],
    ['one that never ran', [PASSED, SKIPPED, NOT_RUN], false],
    ['no probe', [], false],
  ])('%s', (_, probes, holds) => {
    expect(nothingFailed(probes)).toBe(holds);
  });
});

describe('checksOfError', () => {
  it('reads the checks of an Error event, and none in another text', () => {
    expect(checksOfError('Failed: ssh, check_prometheus@node_temperature')).toEqual([
      'ssh',
      'check_prometheus@node_temperature',
    ]);
    expect(checksOfError('Failed:')).toEqual([]);
    expect(checksOfError('the host is in error')).toEqual([]);
  });
});

describe('what is said of the probes not checked', () => {
  const TEMPERATURE = 'check_prometheus@node_temperature';
  const HEALTH = 'check_prometheus@gpu_health';

  it('names each of them', () => {
    expect(notCheckedText([TEMPERATURE])).toBe('Node temperature was not checked');
    expect(notCheckedText([TEMPERATURE, HEALTH])).toBe(
      'Node temperature and GPU health were not checked'
    );
  });

  it('or counts them, from two', () => {
    expect(notCheckedCount([TEMPERATURE])).toBe('Node temperature was not checked');
    expect(notCheckedCount([TEMPERATURE, HEALTH])).toBe('2 probes were not checked');
  });
});

describe('allPassed', () => {
  it('takes one check at least, and a result of each', () => {
    const pass = (...oks: (boolean | null)[]) => allPassed(oks.map((ok) => ({ ok })));
    expect(pass(true, true)).toBe(true);
    expect(pass(true, false)).toBe(false);
    expect(pass(true, null)).toBe(false);
    expect(pass()).toBe(false);
  });
});

// The scripts of the pack, in the order of its table, with what each checks and its usage.
const SCRIPTS: [name: string, what: string, usage: string | null][] = [
  ['check_bmc', 'The BMC answers, and reports no fault.', null],
  ['ssh_check_dmesg_errors', 'No kernel log entry at the level given.', 'err'],
  ['ssh_check_fs_usage', 'The file system is not too full.', '/path 80'],
  [
    'ssh_check_fs_mount',
    'The file system is mounted, from the expected source.',
    '/mount/point expected_source',
  ],
  ['ssh_check_services', 'Each service of the list is running.', 'sshd,cron,slurmctld'],
  ['ssh_check_ib_errors', 'No error on the InfiniBand counters.', null],
  ['ssh_check_mce_errors', 'No machine check error in the kernel log.', null],
  ['ssh_check_ram_ecc_errors', 'No memory ECC error.', null],
  [
    'ssh_check_gpu_nvidia',
    'The GPUs answer, with no Xid or ECC error, and are not too hot.',
    '[max_temp_celsius]',
  ],
  ['ssh_check_pcie_aer_errors', 'No PCIe error in the kernel log.', null],
  ['ssh_check_disk_smart', 'The disks report good health.', null],
];

describe('PACK_SCRIPTS', () => {
  it('has the scripts the pack ships, with their usage, and neither ssh nor drift', () => {
    expect(PACK_SCRIPTS).toEqual(
      SCRIPTS.map(([name, , usage]) => ({
        name,
        usage,
        onHost: name !== 'check_bmc',
        needsArgs: expect.any(Boolean),
      }))
    );
  });

  it('tells the scripts that fail on every host without arguments', () => {
    expect(PACK_SCRIPTS.filter((s) => s.needsArgs).map((s) => s.name)).toEqual([
      'ssh_check_fs_usage',
      'ssh_check_fs_mount',
      'ssh_check_services',
    ]);
  });
});

describe('whatItChecks', () => {
  it.each(SCRIPTS)('says what %s checks', (name, what) => {
    expect(whatItChecks(name)).toBe(what);
  });

  it.each(['ssh', 'drift', 'ssh_check_site_quota', 'constructor'])(
    'says nothing of %s, which is no script it knows',
    (name) => {
      expect(whatItChecks(name)).toBeNull();
    }
  );
});

describe('checkTitle', () => {
  it('writes the label with the short form, and the id alone for one it does not know', () => {
    expect(checkTitle('ssh_check_dmesg_errors')).toBe('Kernel errors (dmesg)');
    expect(checkTitle('site_check')).toBe('site_check');
  });
});

describe('checksOfReason', () => {
  it('names the checks of the reason that Supervision gave Slurm', () => {
    expect(checksOfReason('supervision: ssh,drift')).toEqual(['ssh', 'drift']);
    expect(checksOfReason('supervision: ssh, drift')).toEqual(['ssh', 'drift']);
    expect(checksOfReason('[supervision] ssh')).toEqual(['ssh']);
  });

  it('names none for another text', () => {
    expect(checksOfReason('[jdoe] DIMM B2 swap')).toEqual([]);
    expect(checksOfReason('Failed: ssh')).toEqual([]);
    expect(checksOfReason('')).toEqual([]);
  });
});
