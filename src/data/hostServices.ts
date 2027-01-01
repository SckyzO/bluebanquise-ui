// The system services of a few hosts, slurmctld or sshd for example, as the check of Supervision
// that looks at them last said.

/** The check of Supervision that says which services run on a host. */
export const SERVICES_CHECK = 'ssh_check_services';

/** What a pass ran it with, and all that it printed, whether it passed or not. */
export type HostCheck = { args: string; ok: boolean | null; output: string };

export type HostService = {
  name: string;
  /** `unknown`: the check of one of the hosts does not say, and none says that it is down. */
  state: 'up' | 'down' | 'unknown';
  /** The hosts where it does not run. */
  down: string[];
};

/** The lines that the script of the pack prints, one for each service. */
const FOUND = /^(OK|CRITICAL): Service '(.+)' is (?:NOT )?running$/gm;

/** The first word of the arguments, in quotes or not: the script of the pack reads no other. */
const FIRST_WORD = /^\s*(?:"([^"]*)"|'([^']*)'|(\S*))/;

const namesIn = (list: string) =>
  list
    .replaceAll(/["']/g, '')
    .split(',')
    .flatMap((name) => name.trim() || []);

/** Whether each service of a check runs; null for one that it does not tell. */
function foundBy({ args, ok, output }: HostCheck): [name: string, isUp: boolean | null][] {
  const said = new Map([...output.matchAll(FOUND)].map(([, word, name]) => [name!, word === 'OK']));
  const [, double, single, bare] = FIRST_WORD.exec(args)!;
  // One that passed has found all those that it looked at.
  const passed = new Set(ok === true ? namesIn(double ?? single ?? bare ?? '') : []);
  return namesIn(args).map((name) => [name, said.get(name) ?? (passed.has(name) || null)]);
}

/** The services that the checks of these hosts look at, each once, in the order of the checks. */
export function servicesOfHosts(checks: ReadonlyMap<string, HostCheck>): HostService[] {
  const services = new Map<string, HostService>();
  for (const [host, check] of checks) {
    for (const [name, isUp] of foundBy(check)) {
      const service = services.get(name) ?? { name, state: 'up', down: [] };
      services.set(name, service);
      if (isUp === false) {
        service.state = 'down';
        service.down.push(host);
      } else if (isUp === null && service.state === 'up') service.state = 'unknown';
    }
  }
  return [...services.values()];
}
