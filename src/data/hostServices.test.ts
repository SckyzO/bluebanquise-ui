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

  it('are not known past a space, where the script of the pack stops reading', () => {
    const passed = (args: string, ...lines: string[]) =>
      servicesOfHosts(new Map([['mg1', check(args, true, lines.join('\n'))]])).map(
        ({ name, state }) => `${name} ${state}`
      );
    const lost = ['slurmctld up', 'httpd unknown', 'sshd unknown'];
    expect(passed('slurmctld, httpd,sshd')).toEqual(lost);
    expect(passed('slurmctld, httpd,sshd', OK('slurmctld'))).toEqual(lost);
    // In quotes, they are one word.
    expect(passed("'slurmctld, sshd'")).toEqual(['slurmctld up', 'sshd up']);
    expect(passed('"slurmctld, sshd"', OK('slurmctld'), OK('sshd'))).toEqual([
      'slurmctld up',
      'sshd up',
    ]);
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
