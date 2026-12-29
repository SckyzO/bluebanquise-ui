// What an action does to the nodes, said before it is sent: one line each, from the state now.
// Pure: the dialogs draw it. The idle nodes, the latched ones and the failing ones are each one
// line, folded as a node set. A check reads "Kernel errors (dmesg)", plain text.
import { checkLabel, checkShort } from '../../data/checks';
import { jobsOnHosts, knownJobs } from '../../data/jobsOnHosts';
import { alertNameOf, matches, type AlertMatcher } from '../../data/matchers';
import type { Silence, SlurmJob, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { isInstalled } from '../../data/packs';
import { joinNames } from '../../data/joinNames';
import { saysDraining } from '../../data/production';
import { hostsOf, silencesOn } from '../../data/silences';
import type { NodeActionKey } from '../actionAsks';
import { shortId } from './actionText';

export interface ImpactLine {
  text: string;
  warning: boolean;
}

const line = (text: string, warning = false): ImpactLine => ({ text, warning });
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The words of a fixed sentence for one node, or for several: "this node", "these nodes". */
const said = (hosts: string[], one: string, many: string) => (hosts.length === 1 ? one : many);

/** The nodes of `names`, folded, with the verb in the number: "c303 is", "c[301-302] are". */
function subject(names: string[], one: string, many: string): string {
  return `${fold(names)} ${names.length === 1 ? one : many}`;
}

type Jobs = Pick<Snapshot, 'hosts' | 'jobs' | 'reads' | 'sources'> & {
  /** Whether the site has set up slurmrestd, which gives the jobs. */
  hasSlurmrestd: boolean;
};

/**
 * The running jobs of the cluster, null when those of `hosts` are not known: nothing has given the
 * jobs, and one of the hosts may be a Slurm node.
 */
function runningJobs(hosts: string[], s: Jobs): readonly SlurmJob[] | null {
  const jobs = knownJobs(s);
  if (jobs !== null) return jobs.running;
  // Without the pack no host has a Slurm state, and slurmrestd alone could tell of a job. With it,
  // a host with none may still be a Slurm node until its summary is read.
  if (!isInstalled(s.sources.slurm)) return s.hasSlurmrestd ? null : [];
  const unread = s.reads.slurmSummary.asOf === null;
  return unread || inSet(hosts, s).some((h) => h.slurm !== null) ? null : [];
}

/** In the place of a count, and of "No job runs", while nothing has given the jobs. */
const jobsNotKnown = (hosts: string[]) =>
  `The jobs of ${said(hosts, 'this host', 'these hosts')} are not known.`;

/** "6 running jobs of 4 users", or null when no running job is on the nodes. */
function jobsText(hosts: string[], running: readonly SlurmJob[]): string | null {
  const { jobs, users } = jobsOnHosts(running, hosts);
  return jobs.length === 0
    ? null
    : `${count(jobs.length, 'running job')} of ${count(users.length, 'user')}`;
}

/** The first line of a drain: the jobs that keep running, and that no other starts. */
function drainText(hosts: string[], s: Jobs): string {
  const running = runningJobs(hosts, s);
  const where = said(hosts, 'this node', 'these nodes');
  const them = said(hosts, 'it', 'them');
  if (running === null) return `${jobsNotKnown(hosts)} No new job starts on ${them}.`;
  const jobs = jobsText(hosts, running);
  return jobs === null
    ? `No job runs on ${where}, and no new job starts on ${them}.`
    : `${jobs} ${/^1 /.test(jobs) ? 'keeps' : 'keep'} running. No new job starts on ${where}.`;
}

function drainLines(hosts: string[], s: Jobs): ImpactLine[] {
  const lines = [line(drainText(hosts, s))];
  const idle = inSet(hosts, s)
    .filter((h) => h.slurm === 'idle')
    .map((h) => h.name);
  if (idle.length > 0) {
    lines.push(
      line(
        `${subject(idle, 'is', 'are')} idle: ${idle.length === 1 ? 'it is' : 'they are'} drained at once.`
      )
    );
  }
  return lines;
}

/** "Kernel errors (dmesg)"; the id alone for a check with no label, the label alone when it has its own brackets. */
function checkName(id: string): string {
  const label = checkLabel(id);
  return label === id || label.includes('(') ? label : `${label} (${checkShort(id)})`;
}

function inSet(hosts: string[], s: Pick<Snapshot, 'hosts'>) {
  const wanted = new Set(hosts);
  return s.hosts.filter((h) => wanted.has(h.name));
}

/** The one alert name a silence mutes, and the matchers of the alert that says a host is down. */
export interface SilenceScope {
  alertname: string;
  hostDown: readonly AlertMatcher[];
}

/**
 * The scope is the host-down alert, which inhibits the others of its host. Only its name is known
 * here, so the matchers on the name alone say it; with none on the name, no scope is.
 */
function isHostDown({ alertname, hostDown }: SilenceScope): boolean {
  const byName = hostDown.filter((m) => m.name === 'alertname');
  return byName.length > 0 && matches(byName, { alertname });
}

/**
 * What a silence on `hosts` mutes now: the alerts firing there, of the one name `scope` or of every
 * name; then, for one name, what still notifies.
 */
function silenceLines(
  hosts: string[],
  s: Pick<Snapshot, 'alerts'>,
  scope: SilenceScope | null
): ImpactLine[] {
  const wanted = new Set(hosts);
  const firing = s.alerts.filter(
    (a) =>
      a.state === 'firing' &&
      a.host !== null &&
      wanted.has(a.host) &&
      (scope === null || a.name === scope.alertname)
  ).length;
  const where = said(hosts, 'this node', 'these nodes');
  const first =
    firing > 0
      ? `Mutes ${count(firing, 'firing alert')} now.`
      : scope === null
        ? `No alert fires on ${where} now: the silence mutes them once they do.`
        : `${scope.alertname} does not fire on ${where} now: the silence mutes it once it does.`;
  if (scope === null) return [line(first)];
  return [
    line(first),
    line(
      isHostDown(scope)
        ? `The other alerts on ${where} still notify.`
        : `${alertNameOf(scope.hostDown) ?? 'The host-down alert'} and the other alerts on ${where} still notify.`
    ),
  ];
}

/** "every alert", or the alert names a silence's matchers hold, as they are written. */
function mutedBy(silence: Silence): string {
  const names = silence.matchers.filter((m) => m.name === 'alertname');
  if (names.length === 0) return 'every alert';
  const op = (m: Silence['matchers'][number]) =>
    m.isRegex ? (m.isEqual ? '=~' : '!~') : m.isEqual ? '=' : '!=';
  return names.map((m) => (op(m) === '=' ? m.value : `alertname ${op(m)} ${m.value}`)).join(', ');
}

/**
 * What expiring the silences on `hosts` does: the alerts no other silence still holds notify again,
 * then each silence it ends, with every node it is on, past the set too.
 */
function expireLines(
  hosts: string[],
  s: Pick<Snapshot, 'hosts' | 'alerts' | 'silences'>
): ImpactLine[] {
  const ending = silencesOn(s.silences, hosts);
  const ids = new Set(ending.map((x) => x.id));
  const back = s.alerts.filter((a) => {
    const by = a.silencedBy ?? [];
    return by.length > 0 && by.every((id) => ids.has(id));
  }).length;
  const names = s.hosts.map((h) => h.name);
  return [
    line(
      back === 0
        ? 'No alert notifies again: none is muted by these silences alone.'
        : `${count(back, 'alert')} ${back === 1 ? 'notifies' : 'notify'} again.`
    ),
    ...ending.map((x) => {
      const by = x.createdBy === null ? '' : `, by ${x.createdBy}`;
      const why = x.comment === null ? '' : `, "${x.comment}"`;
      return line(
        `Ends silence ${shortId(x.id)} on ${fold(hostsOf(x, names))}: ${mutedBy(x)}${by}${why}.`
      );
    }),
  ];
}

/**
 * What `key` does to `hosts`, one line each; empty for an action with nothing to say. `scope` is a
 * silence's: the one alert it mutes, or null for every alert of the nodes.
 */
export function impactOf(
  key: NodeActionKey,
  hosts: string[],
  s: Jobs & Pick<Snapshot, 'alerts' | 'silences'>,
  scope: SilenceScope | null = null
): ImpactLine[] {
  const nodes = inSet(hosts, s);
  switch (key) {
    case 'drain':
      return drainLines(hosts, s);
    case 'takeOut':
      // Maintenance waits on the drain: a node the drain failed on stays out of it.
      return [
        ...drainLines(hosts, s),
        line(
          said(
            hosts,
            'Then maintenance starts if the drain succeeds: the probe loop skips it.',
            'Then maintenance starts on the nodes the drain took: the probe loop skips them.'
          )
        ),
      ];
    case 'maintStart': {
      const lines = [
        line(
          said(
            hosts,
            'The probe loop skips it: no event and no action until the maintenance ends.',
            'The probe loop skips them: no event and no action until it ends.'
          )
        ),
      ];
      const latched = nodes.filter((h) => h.latched).map((h) => h.name);
      if (latched.length > 0) {
        lines.push(
          line(
            `${fold(latched)} ${latched.length === 1 ? 'keeps its' : 'keep their'} latched error.`
          )
        );
      }
      return lines;
    }
    case 'maintStop': {
      // One line for the nodes that failed the same checks.
      const bySet = new Map<string, { names: string[]; checks: string[] }>();
      for (const h of nodes.filter((n) => n.failed.length > 0)) {
        const id = h.failed.join('\u0000');
        const group = bySet.get(id) ?? { names: [], checks: h.failed };
        group.names.push(h.name);
        bySet.set(id, group);
      }
      return [
        line(`The probe loop takes ${said(hosts, 'it', 'them')} back at once.`),
        ...[...bySet.values()].map(({ names, checks }) =>
          line(
            `${subject(names, 'failed', 'failed')} ${joinNames(checks.map(checkName))} at ${names.length === 1 ? 'its' : 'their'} last pass: the next pass will latch an error.`
          )
        ),
      ];
    }
    case 'ack': {
      const latched = nodes.filter((h) => h.latched).length;
      const failing = nodes.filter((h) => h.failed.length > 0).map((h) => h.name);
      return [
        line(
          latched === 0
            ? 'No node has a latched error.'
            : `Clears the latched error on ${count(latched, 'node')}.`
        ),
        ...(failing.length > 0
          ? [
              line(
                `${subject(failing, 'still fails', 'still fail')}: the next pass writes a new error.`
              ),
            ]
          : []),
      ];
    }
    case 'resume': {
      const latched = nodes.filter((h) => h.latched).map((h) => h.name);
      return [
        line(`${count(hosts.length, 'node')} take${hosts.length === 1 ? 's' : ''} jobs again.`),
        ...(latched.length > 0
          ? [line(`${subject(latched, 'still has a', 'still have a')} latched error.`, true)]
          : []),
      ];
    }
    case 'powerOff':
    case 'powerReset': {
      const running = runningJobs(hosts, s);
      if (running === null) return [line(jobsNotKnown(hosts))];
      const jobs = jobsText(hosts, running);
      const draining = nodes.some((host) => saysDraining({ ...s, detail: { host } }));
      const none = draining ? 'No job listed' : 'No job runs';
      return [
        line(
          jobs === null
            ? `${none} on ${said(hosts, 'this node', 'these nodes')}.`
            : `Kills ${jobs}.`
        ),
      ];
    }
    case 'powerOn':
      return [line(`Powers on ${count(hosts.length, 'node')}.`)];
    case 'bootPxe':
      return [line(`Sets the next boot of ${count(hosts.length, 'node')} to the network (PXE).`)];
    case 'bootDisk':
      return [line(`Sets the next boot of ${count(hosts.length, 'node')} to the disk.`)];
    case 'bootBios':
      return [line(`Sets the next boot of ${count(hosts.length, 'node')} to the BIOS setup.`)];
    case 'silence':
      return silenceLines(hosts, s, scope);
    case 'expireSilence':
      return expireLines(hosts, s);
    case 'note':
    case 'editInventory':
      return [];
  }
}
