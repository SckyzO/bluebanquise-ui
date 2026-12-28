// The host's verdict, said beside its name: in production, out of it with what is left to fix, or
// unknown. Pure rules over what the host page holds; the header only draws them.
import { durationText } from './age';
import type { SlurmJob } from './model';
import {
  dataAt,
  isStale,
  productionOf,
  slurmReasonParts,
  SLURM_UP,
  staleText,
  toHandle,
  type HostInput,
} from './production';
import { NOT_RESPONDING } from './slurmLooks';
import { systemStates } from './systemStates';

/**
 * How `hosts.verdictColor` colours a host out of production: by risk, always amber, by worst
 * system.
 */
export const VERDICT_COLORS = ['risk', 'amber', 'worst'] as const;
export type VerdictColor = (typeof VERDICT_COLORS)[number];
export type VerdictIntent = 'success' | 'warning' | 'danger' | 'neutral';

export interface Verdict {
  state: 'in' | 'out' | 'unknown';
  text: string;
  intent: VerdictIntent;
  /** One line under the name: the causes out of production, the jobs in production. Empty for none. */
  why: string;
}

/** Fresh Slurm says the node still takes jobs. */
function takesJobs(input: HostInput): boolean {
  const { slurm } = input.detail.host;
  return !isStale(input, 'slurm') && slurm !== null && SLURM_UP.includes(slurm);
}

function outIntent(
  input: HostInput,
  running: SlurmJob[] | null,
  color: VerdictColor,
  when: (t: number) => string
): VerdictIntent {
  if (color === 'amber') return 'warning';
  if (color === 'worst') {
    return Object.values(systemStates(input, running, when)).some((s) => s.intent === 'danger')
      ? 'danger'
      : 'warning';
  }
  // Only a firing alert counts: a silenced or pending one is muted or not yet real.
  const unattended =
    (input.detail.store?.claim ?? null) === null &&
    input.alerts.some((a) => a.severity === 'critical' && a.state === 'firing');
  return takesJobs(input) || unattended ? 'danger' : 'warning';
}

function outWhy(input: HostInput, running: SlurmJob[] | null, when: (t: number) => string): string {
  const { host, supervision } = input.detail;
  const parts: string[] = [];
  if (!isStale(input, 'supervision')) {
    if (host.packs.supervision === 'maintenance') {
      const { since, by } = supervision?.maintenance ?? { since: null, by: '' };
      const age = since === null ? '' : durationText(since, input.now);
      const who = by === '' ? '' : ` by ${by}`;
      const time = age && (who === '' ? ` for ${age}` : ` ${age} ago`);
      parts.push(`in maintenance${who}${time}`);
    } else if (host.packs.supervision === 'error' || host.latched) {
      parts.push(systemStates(input, running, when).supervision.reason);
    }
  }
  if (!isStale(input, 'slurm')) {
    if (host.slurm === 'drain') {
      const { by } = slurmReasonParts(host.slurmReason);
      const state = host.draining
        ? by === null
          ? 'draining'
          : `draining, by ${by}`
        : by === null
          ? 'drained'
          : `drained by ${by}`;
      parts.push(host.notResponding ? `${state}, ${NOT_RESPONDING}` : state);
    } else if (host.slurm === 'down') {
      parts.push('down');
    } else if (host.slurm === 'resuming') {
      parts.push('resuming');
    } else if (takesJobs(input)) {
      parts.push('still takes jobs');
    }
  }
  return parts.join('; ');
}

function jobsWhy(running: SlurmJob[] | null): string {
  if (running === null) return '';
  const [first] = running;
  if (first === undefined) return 'No job running';
  const more = running.length > 1 ? ` + ${running.length - 1} more` : '';
  return `Running ${running.length} ${running.length === 1 ? 'job' : 'jobs'} (${first.name === '' ? first.id : first.name}, ${first.user}${more})`;
}

/**
 * What the host's name says of it. `running` is the host's running jobs, newest start first, null
 * while nothing has given them.
 * `color` is `hosts.verdictColor`: it only colours a host out of production.
 */
export function verdictOf(
  input: HostInput,
  running: SlurmJob[] | null,
  color: VerdictColor,
  when: (t: number) => string
): Verdict {
  const production = productionOf(input);
  if (production.state === 'in') {
    return { state: 'in', text: 'In production', intent: 'success', why: jobsWhy(running) };
  }
  if (production.state === 'unknown') {
    return {
      state: 'unknown',
      text: 'State unknown',
      intent: 'neutral',
      why:
        production.pack === null
          ? 'No pack says whether it is in production'
          : staleText(
              input.detail,
              { pack: production.pack, since: dataAt(input, production.pack) },
              when
            ),
    };
  }
  const n = toHandle(input);
  return {
    state: 'out',
    text: n === 0 ? 'Out of production' : `Out of production: ${n} to fix`,
    intent: outIntent(input, running, color, when),
    why: outWhy(input, running, when),
  };
}
