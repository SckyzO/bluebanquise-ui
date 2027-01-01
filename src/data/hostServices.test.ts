import { describe, expect, it } from 'vitest';
import { servicesOfHosts, type HostCheck } from './hostServices';

const OK = (name: string) => `Checking service: ${name}\nOK: Service '${name}' is running`;
const DOWN = (name: string) =>
  `Checking service: ${name}\nCRITICAL: Service '${name}' is NOT running`;
const check = (args: string, ok: boolean | null, output = ''): HostCheck => ({ args, ok, output });
/** What the script of the pack prints when one is missing. */
const failed = (args: string, ...lines: string[]) =>
  check(
    args,
    false,
    [`Checking services: ${args}`, ...lines, 'CRITICAL: One or more services are not running'].join(
      '\n'
    )
  );

describe('the services of the hosts', () => {
  it('are all up where the check passed, each once, in the order of the checks', () => {
    const hosts = new Map([
      ['mg1', check('slurmctld,httpd,sshd', true)],
      ['mg2', check('sshd,slurmdbd', true)],
    ]);
    expect(servicesOfHosts(hosts)).toEqual([
      { name: 'slurmctld', state: 'up', down: [] },
      { name: 'httpd', state: 'up', down: [] },
      { name: 'sshd', state: 'up', down: [] },
      { name: 'slurmdbd', state: 'up', down: [] },
    ]);
  });

  it('are up only where the pass names them, when it names one', () => {
    const passed = (args: string, ...lines: string[]) =>
      servicesOfHosts(new Map([['mg1', check(args, true, lines.join('\n'))]])).map(
        ({ name, state }) => `${name} ${state}`
      );
    const half = ['sshd up', 'slurmd unknown'];
    for (const args of ['sshd, slurmd', '"sshd, slurmd"', "'sshd, slurmd'"]) {
      expect(passed(args, 'Checking services: sshd,', OK('sshd'))).toEqual(half);
      // One that printed nothing: a list is written without a space.
      expect(passed(args)).toEqual(half);
    }
    for (const args of ['sshd,slurmd', '"sshd,slurmd"']) {
      expect(passed(args, OK('sshd'), OK('slurmd'))).toEqual(['sshd up', 'slurmd up']);
      expect(passed(args)).toEqual(['sshd up', 'slurmd up']);
    }
  });

  it('are down with the hosts where they do not run', () => {
    const hosts = new Map([
      ['mg1', failed('slurmctld,sshd', DOWN('slurmctld'), OK('sshd'))],
      ['mg2', check('slurmctld,sshd', true)],
    ]);
    expect(servicesOfHosts(hosts)).toEqual([
      { name: 'slurmctld', state: 'down', down: ['mg1'] },
      { name: 'sshd', state: 'up', down: [] },
    ]);
  });

  it('are not known without a result, nor when a check that failed does not name them', () => {
    const hosts = new Map([
      ['mg1', check('slurmctld', null)],
      ['mg2', check('httpd', false, 'Connection timed out')],
      ['mg3', failed('sshd,slurmdbd', DOWN('slurmdbd'))],
      ['mg4', check('sshd', true)],
    ]);
    expect(servicesOfHosts(hosts)).toEqual([
      { name: 'slurmctld', state: 'unknown', down: [] },
      { name: 'httpd', state: 'unknown', down: [] },
      { name: 'sshd', state: 'unknown', down: [] },
      { name: 'slurmdbd', state: 'down', down: ['mg3'] },
    ]);
  });
});
