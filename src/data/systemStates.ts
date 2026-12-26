// The four tiles of the host page: what each system says of the host, as one intent, one word, one
// sentence of reason. Pure rules over what the page already holds; the tiles only draw them.
import { durationText } from './age';
import { checkShort } from './checks';
import type { Alert } from './model';
import { POWER_LOOKS } from './powerLooks';
import {
  dataAt,
  isStale,
  latchedAt,
  noFreshData,
  productionOf,
  slurmReasonParts,
  SLURM_UP,
  type HostInput,
} from './production';
import { SLURM_LOOKS } from './slurmLooks';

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
  /** The state of the system's node map layer, whose look draws the tile's mark. */
  mark: string;
}

/** Alert severities, the worst first. */
export const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

/** What each system says of the host, in the words of the spec's tiles table. `when` formats a clock time. */
export function systemStates(
  input: HostInput,
  when: (t: number) => string
): Record<SystemId, SystemState> {
  return {
    supervision: supervisionState(input, when),
    slurm: slurmState(input, when),
    power: powerState(input, when),
    alerts: alertsState(input),
  };
}

function supervisionState(input: HostInput, when: (t: number) => string): SystemState {
  const { detail, events, now } = input;
  const { host, supervision } = detail;
  const { probes, lastProbe } = supervision ?? { probes: [], lastProbe: null };
  const at = dataAt(input, 'supervision');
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
    at,
    mark: listed,
  });
  if (listed === 'unknown') {
    return say('neutral', 'Unknown', noFreshData('supervision', at, when));
  }
  if (listed === 'maintenance') {
    const record = supervision?.maintenance ?? null;
    return say(
      'warning',
      'Maintenance',
      record === null
        ? 'In maintenance'
        : `In maintenance since ${when(record.since)} by ${record.by}: ${record.reason}`,
      host.hiddenError ? 'Error under maintenance' : null
    );
  }
  if (listed === 'error' || host.latched) {
    const failed = probes.filter((p) => p.ok === false);
    const latched = latchedAt(events);
    if (failed.length > 0) {
      const first = failed[0]!;
      const since = latched ?? lastProbe;
      const others = failed.length - 1;
      return say(
        'danger',
        'Error',
        `${first.label} (${checkShort(first.id)}) failed${since === null ? '' : ` ${ago(since)}`}` +
          (others > 0 ? ` and ${others} more` : '')
      );
    }
    return say(
      'danger',
      'Error',
      latched === null ? 'Error latched' : `Error latched ${ago(latched)}`
    );
  }
  const total = probes.length;
  const passed = probes.filter((p) => p.ok === true).length;
  return say(
    'success',
    'OK',
    lastProbe === null
      ? 'Never probed'
      : passed === total
        ? `Every probe passed (${passed} of ${total})`
        : `${passed} of ${total} passed`
  );
}

function slurmState(input: HostInput, when: (t: number) => string): SystemState {
  const { host } = input.detail;
  const at = dataAt(input, 'slurm');
  const ago = (t: number) => `${durationText(t, input.now)} ago`;
  const mark = isStale(input, 'slurm') ? 'unknown' : (host.slurm ?? 'none');
  const say = (intent: SystemIntent, value: string, reason: string): SystemState => ({
    intent,
    value,
    reason,
    detail: null,
    at,
    mark,
  });
  if (isStale(input, 'slurm')) {
    return say('neutral', 'Unknown', noFreshData('slurm', at, when));
  }
  if (host.slurm === null) return say('neutral', 'None', 'Not a Slurm node');
  const { by, reason } = slurmReasonParts(host.slurmReason);
  const because = reason === '' ? '' : `: ${reason}`;
  if (host.slurm === 'drain') {
    const tail = host.slurmReasonAt === null ? '' : ` ${ago(host.slurmReasonAt)}`;
    const lead = by === null ? 'Drained' : `By ${by}`;
    return say('warning', SLURM_LOOKS.drain.label, `${lead}${tail}${because}`);
  }
  if (host.slurm === 'down') {
    const since = host.slurmReasonAt === null ? '' : ` since ${when(host.slurmReasonAt)}`;
    return say('danger', SLURM_LOOKS.down.label, `Down${since}${because}`);
  }
  const look = SLURM_LOOKS[host.slurm];
  if (SLURM_UP.includes(host.slurm) && productionOf(input).state === 'out') {
    return say('warning', look.label, 'Ready for jobs: it still takes jobs');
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
  const at = dataAt(input, 'operation');
  if (isStale(input, 'operation')) {
    return {
      intent: 'neutral',
      value: 'Unknown',
      reason: noFreshData('operation', at, when),
      detail: null,
      at,
      mark: 'unknown',
    };
  }
  const power = input.detail.host.power;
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
  if (firing.length > 0) {
    const worst = [...firing].sort(
      (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.since - a.since
    )[0]!;
    const intent: SystemIntent = firing.some((a) => a.severity === 'critical')
      ? 'danger'
      : firing.some((a) => a.severity === 'warning')
        ? 'warning'
        : 'neutral';
    return say(
      intent,
      `${firing.length} firing`,
      `${worst.name}, ${worst.severity}, for ${durationText(worst.since, now)}`,
      `${pending.length} pending · ${silenced.length} silenced`
    );
  }
  if (silenced.length > 0) {
    return say('neutral', `${silenced.length} silenced`, `Silenced: ${silenced[0]!.name}`);
  }
  if (inhibited.length > 0) {
    return say('neutral', `${inhibited.length} inhibited`, `Inhibited: ${inhibited[0]!.name}`);
  }
  if (pending.length > 0) {
    return say('neutral', `${pending.length} pending`, `Pending: ${pending[0]!.name}`);
  }
  return say('success', 'None firing', 'Nothing pending or silenced either');
}
