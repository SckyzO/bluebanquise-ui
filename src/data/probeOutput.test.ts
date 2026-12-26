import { describe, expect, it } from 'vitest';
import supervision from '../live/fixtures/host-supervision.json';
import { createSimulatorSource } from '../sim';
import { wholeDetail } from './fixtures/hosts';
import { causeOf } from './probeOutput';

describe('causeOf', () => {
  it('passes over what a check of the pack says it is doing', () => {
    expect(causeOf(supervision.probes.probes.ssh_check_dmesg_errors.stdout)).toBe(
      "CRITICAL: dmesg contains entries at level 'crit'"
    );
    expect(
      causeOf('Checking GPUs\nOK: 4 GPUs found\nCRITICAL: Xid GPU errors detected in dmesg\n')
    ).toBe('CRITICAL: Xid GPU errors detected in dmesg');
  });

  it.each(['CRITICAL', 'Error', 'FAIL', 'failed', 'warning'])(
    'takes the first line that starts with "%s", after others that say less',
    (word) => {
      const line = `${word}: 2 disks`;
      expect(causeOf(`Checking disks\nsda: 40 C\n${line}\nCRITICAL: later`)).toBe(line);
    }
  );

  it('does not take a word further in the line for the cause', () => {
    expect(causeOf('Checking errors\nno CRITICAL here\nOK: fine')).toBe('no CRITICAL here');
  });

  it('takes the first line that is neither a step nor a success without such a word', () => {
    expect(causeOf('Checking FS usage on: /\nOK: FS usage is 42%\n/data is not mounted')).toBe(
      '/data is not mounted'
    );
    expect(causeOf('Skipped: SSH connection to the host failed')).toBe(
      'Skipped: SSH connection to the host failed'
    );
  });

  it('takes the first line when there is nothing else, and none of an empty output', () => {
    expect(causeOf('\nChecking the clock\nOK: in sync\n')).toBe('Checking the clock');
    expect(causeOf('')).toBe('');
  });

  it('keeps the line of each check that fails in the demo', () => {
    const source = createSimulatorSource();
    const inError = source.getSnapshot().hosts.filter((h) => h.failed.length > 0);
    const outputs = inError
      .flatMap((h) => wholeDetail(source.hostDetail(h.name)).supervision.probes)
      .flatMap((p) => (p.ok === false ? [p.output] : []));
    outputs.push(
      'Xid GPU errors detected in dmesg\nNVRM: Xid (PCI:0000:c1:00): 79, GPU has fallen off the bus.',
      'GPU temperature too high (GPU 2: 91C, threshold 85C)',
      'SSH connection to the host failed'
    );
    expect(outputs.length).toBeGreaterThan(5);
    for (const output of outputs) expect(causeOf(output)).toBe(output.split('\n')[0]);
  });
});
