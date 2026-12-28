// The four tiles of the host page: what each system says of the host, as one intent, one word, one
// sentence of reason. Pure rules over what the page already holds; the tiles only draw them.
import { durationText } from './age';
import { allPassed, checkLabel, checkShort } from './checks';
import type { Alert, SlurmJob } from './model';
import { isInstalled } from './packs';
import { POWER_LOOKS } from './powerLooks';
import {
  dataAt,
  isStale,
  latchedAt,
  maintenanceTail,
  noFreshData,
  productionOf,
  slurmReasonParts,
  SLURM_UP,
  staleText,
  type HostInput,
  type LastData,
} from './production';
import { isStale as isOld } from './rules';
import { NOT_RESPONDING, SLURM_LOOKS } from './slurmLooks';

export type SystemId = 'supervision' | 'slurm' | 'power' | 'alerts';

export type SystemIntent = 'success' | 'warning' | 'danger' | 'neutral';

export interface SystemState {
  intent: SystemIntent;
  /** The word the tile shows: "Drained", "2 firing". */
  value: string;
  /** The sentence under it. */
  reason: string;
  /** A second line, null when there is none. */
  detail: string | null;
  /** The time of the data the state reads, ms; null when it never answered. */
  at: number | null;
  /** The state of the system's node map layer, whose look draws the tile's mark; null for none. */
  mark: string | null;
}

const NOT_INSTALLED: SystemState = {
  intent: 'neutral',
  value: 'None',
  reason: 'Not installed on this site',
  detail: null,
  at: null,
  mark: null,
};

const timeOf = (data: LastData): number | null => (typeof data === 'number' ? data : null);

/** Alert severities, the worst first. */
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

/** The most severe first, then the newest. */
export const worstFirst = (alerts: readonly Alert[]): Alert[] =>
  [...alerts].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.since - a.since
  );

/**
 * What each system says of the host, in the words of the spec's tiles table. `running` is the host's
 * running jobs, null while nothing has given them. `when` formats a clock time.
 */
export function systemStates(
  input: HostInput,
  running: SlurmJob[] | null,
  when: (t: number) => string
): Record<SystemId, SystemState> {
  const { supervision, slurm, operation } = input.sources;
  return {
    supervision: isInstalled(supervision) ? supervisionState(input, when) : NOT_INSTALLED,
    slurm: isInstalled(slurm) ? slurmState(input, running, when) : NOT_INSTALLED,
    power: isInstalled(operation) ? powerState(input, when) : NOT_INSTALLED,
    alerts: alertsState(input),
  };
}

/** " and 1 more", after the first of a list; empty when it is alone. */
const andMore = (list: readonly unknown[]) =>
  list.length > 1 ? ` and ${list.length - 1} more` : '';

/**
 * The first of the failed checks and how many more, "Kernel errors (dmesg) failed 3 h ago and 1
 * more". The summary names them before the host's details come, with no time.
 */
function failedText(failed: { id: string; label: string }[], since: string): string {
  const [first] = failed;
  return `${first!.label} (${checkShort(first!.id)}) failed${since}${andMore(failed)}`;
}

function supervisionState(input: HostInput, when: (t: number) => string): SystemState {
  const { detail, events, now } = input;
  const { host, supervision } = detail;
  const { probes, lastProbe } = supervision ?? { probes: [], lastProbe: null };
  const said = dataAt(input, 'supervision');
  const ago = (t: number) => `${durationText(t, now)} ago`;
  const listed = isStale(input, 'supervision') ? 'unknown' : (host.packs.supervision ?? 'unknown');
  const say = (
    intent: SystemIntent,
    value: string,
    reason: string,
    hidden: string | null = null
  ) => ({
    intent,
    value,
    reason,
    detail: hidden,
    at: timeOf(said),
    mark: listed,
  });
  if (listed === 'unknown') {
    return say('neutral', 'Unknown', staleText(detail, { pack: 'supervision', since: said }, when));
  }
  if (listed === 'maintenance') {
    const record = supervision?.maintenance ?? { since: null, by: '', reason: '' };
    const because = record.reason === '' ? '' : `: ${record.reason}`;
    return say(
      'warning',
      'Maintenance',
      `In maintenance${maintenanceTail(record, when)}${because}`,
      host.hiddenError ? 'Error under maintenance' : null
    );
  }
  if (listed === 'error' || host.latched) {
    const failed = probes.filter((p) => p.ok === false);
    const latched = latchedAt(events);
    if (failed.length > 0) {
      const since = latched ?? lastProbe;
      return say('danger', 'Error', failedText(failed, since === null ? '' : ` ${ago(since)}`));
    }
    if (host.failed.length > 0) {
      const named = host.failed.map((id) => ({ id, label: checkLabel(id) }));
      return say('danger', 'Error', failedText(named, ''));
    }
    return say(
      'danger',
      'Error',
      latched === null ? 'Error latched' : `Error latched ${ago(latched)}`
    );
  }
  if (supervision === null) return say('success', 'OK', 'No details yet from Supervision');
  const total = probes.length;
  const passed = probes.filter((p) => p.ok === true).length;
  const notChecked = probes.filter((p) => p.notChecked).length;
  return say(
    'success',
    'OK',
    lastProbe === null
      ? 'Never probed'
      : allPassed(probes)
        ? `Every probe passed (${passed} of ${total})`
        : `${passed} of ${total} passed${notChecked === 0 ? '' : `, ${notChecked} not checked`}`
  );
}

/**
 * The jobs a draining node waits for. Slurm's word says there are some: with no list, or with one
 * read after the last job ended, the line gives no count.
 */
function jobsLeft(running: SlurmJob[] | null): string {
  if (running === null || running.length === 0) return 'Jobs still run on it';
  return running.length === 1 ? '1 job still runs' : `${running.length} jobs still run`;
}

function slurmState(
  input: HostInput,
  running: SlurmJob[] | null,
  when: (t: number) => string
): SystemState {
  const { host } = input.detail;
  const said = dataAt(input, 'slurm');
  const ago = (t: number) => `${durationText(t, input.now)} ago`;
  const mark = isStale(input, 'slurm') ? 'unknown' : (host.slurm ?? 'none');
  const say = (
    intent: SystemIntent,
    value: string,
    reason: string,
    detail: string | null = null
  ): SystemState => ({
    intent,
    value,
    reason,
    detail,
    at: timeOf(said),
    mark,
  });
  if (isStale(input, 'slurm')) {
    return say('neutral', 'Unknown', noFreshData('slurm', said, when));
  }
  if (host.slurm === null) return say('neutral', 'None', 'Not a Slurm node');
  const { by, reason } = slurmReasonParts(host.slurmReason);
  const because = reason === '' ? '' : `: ${reason}`;
  if (host.slurm === 'drain') {
    const tail = host.slurmReasonAt === null ? '' : ` ${ago(host.slurmReasonAt)}`;
    const value = host.draining ? 'Draining' : SLURM_LOOKS.drain.label;
    const lead = by === null ? value : `By ${by}`;
    const more = [
      ...(host.draining ? [jobsLeft(running)] : []),
      ...(host.notResponding ? [NOT_RESPONDING] : []),
    ].join(' · ');
    return say('warning', value, `${lead}${tail}${because}`, more === '' ? null : more);
  }
  if (host.slurm === 'down') {
    const since = host.slurmReasonAt === null ? '' : ` since ${when(host.slurmReasonAt)}`;
    return say('danger', SLURM_LOOKS.down.label, `Down${since}${because}`);
  }
  const look = SLURM_LOOKS[host.slurm];
  if (host.slurm === 'resuming') return say('warning', look.label, look.text);
  if (SLURM_UP.includes(host.slurm) && productionOf(input).state === 'out') {
    return say('warning', look.label, 'Not drained: new jobs can still start');
  }
  return say('success', look.label, look.text);
}

const POWER_WORDS = { on: 'On', off: 'Off', bmc: 'BMC error', unknown: 'Unknown' } as const;
const POWER_INTENTS = {
  on: 'success',
  off: 'neutral',
  bmc: 'danger',
  unknown: 'neutral',
} as const satisfies Record<string, SystemIntent>;

function powerState(input: HostInput, when: (t: number) => string): SystemState {
  const said = dataAt(input, 'operation');
  const at = timeOf(said);
  const { power, packs } = input.detail.host;
  const unknown = (reason: string): SystemState => ({
    intent: 'neutral',
    value: 'Unknown',
    reason,
    detail: null,
    at,
    mark: 'unknown',
  });
  const { refresh, judgedAt } = input.sources.operation;
  // The pack has answered, and it is the answer that has no power.
  if (power === 'unknown' && at !== null) {
    if (packs.operation === undefined) return unknown('Operation does not have this host');
    if (refresh !== null && !isOld(at, refresh, judgedAt ?? input.now)) {
      return unknown('Operation has not read its power state yet');
    }
  }
  if (isStale(input, 'operation')) return unknown(noFreshData('operation', said, when));
  return {
    intent: POWER_INTENTS[power],
    value: POWER_WORDS[power],
    reason: POWER_LOOKS[power].text,
    detail: null,
    at,
    mark: POWER_LOOKS[power].state,
  };
}

function alertsState({ alerts, reads, now }: HostInput): SystemState {
  const at = reads.alerts.asOf;
  // Said before the list is read: it can hold the pending alerts, which Prometheus gives.
  if (at === null) {
    return {
      intent: 'neutral',
      value: 'Unknown',
      reason: 'No data yet from Alertmanager',
      detail: null,
      at,
      mark: 'unknown',
    };
  }
  const of = (state: Alert['state']) => alerts.filter((a) => a.state === state);
  const [firing, silenced, inhibited, pending] = [
    of('firing'),
    of('silenced'),
    of('inhibited'),
    of('pending'),
  ];
  const mark = firing.some((a) => a.severity === 'critical')
    ? 'error'
    : firing.some((a) => a.severity === 'warning')
      ? 'warning'
      : 'none';
  const say = (
    intent: SystemIntent,
    value: string,
    reason: string,
    detail: string | null = null
  ) => ({
    intent,
    value,
    reason,
    detail,
    at,
    mark,
  });
  const named = (list: Alert[]) => `${worstFirst(list)[0]!.name}${andMore(list)}`;
  if (firing.length > 0) {
    const worst = worstFirst(firing)[0]!;
    const more = firing.length > 1 ? `,${andMore(firing)}` : '';
    const intent: SystemIntent = firing.some((a) => a.severity === 'critical')
      ? 'danger'
      : firing.some((a) => a.severity === 'warning')
        ? 'warning'
        : 'neutral';
    return say(
      intent,
      `${firing.length} firing`,
      `${worst.name}, ${worst.severity}, for ${durationText(worst.since, now)}${more}`,
      `${pending.length} pending · ${silenced.length} silenced`
    );
  }
  if (silenced.length > 0) {
    return say('neutral', `${silenced.length} silenced`, `Silenced: ${named(silenced)}`);
  }
  if (inhibited.length > 0) {
    return say('neutral', `${inhibited.length} inhibited`, `Inhibited: ${named(inhibited)}`);
  }
  if (pending.length > 0) {
    return say('neutral', `${pending.length} pending`, `Pending: ${named(pending)}`);
  }
  return say('success', 'None firing', 'Nothing pending or silenced either');
}
