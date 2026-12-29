// Alertmanager and Prometheus alerts.
import { hostOf, type AlertRules } from '../hostOf';
import { matches } from '../matchers';
import type { Alert, RuleAlert, Silence } from '../model';
import type { AmAlertV2, AmSilenceV2, PromAlertsResponse } from '../wire';

const SEVERITIES: readonly Alert['severity'][] = ['critical', 'warning', 'info'];

/** The names of the inventory's hosts, or null while it has not answered. */
type Known = ReadonlySet<string> | null;

/**
 * An alert the site ignores is in no list, no count and no notification. Only the alerts of the
 * rules keep it, flagged.
 */
const isKept =
  ({ ignore }: AlertRules) =>
  ({ labels }: { labels: Record<string, string> }) =>
    ignore === null || !matches(ignore, labels);

/** A missing or unknown `severity` label reads as warning, never as info. */
export const severityOf = ({ severity }: Record<string, string>): Alert['severity'] =>
  SEVERITIES.find((s) => s === severity) ?? 'warning';

// The fields read from labels and annotations, the same in Alertmanager and Prometheus. An alert
// about the whole cluster has no host, though its labels can name the machine that measures.
function alertFields(
  labels: Record<string, string>,
  annotations: Record<string, string>,
  rules: AlertRules,
  known: Known
) {
  return {
    name: labels.alertname,
    severity: severityOf(labels),
    host: rules.clusterWide.includes(labels.alertname) ? null : hostOf(labels, rules, known),
    ...(labels.rack !== undefined && { rack: labels.rack }),
    summary: annotations.summary ?? '',
    labels,
  };
}

// Alertmanager never holds a pending alert: `unprocessed` is a firing alert not through the
// pipeline yet. `suppressed` is a silence, an inhibition, or a mute time interval (read as a
// silence: both are set by people, an inhibition by a rule).
function amState({ state, silencedBy, inhibitedBy }: AmAlertV2['status']): Alert['state'] {
  if (state !== 'suppressed') return 'firing';
  if (silencedBy.length > 0) return 'silenced';
  if (inhibitedBy.length > 0) return 'inhibited';
  return 'silenced';
}

/** Alerts of `GET /api/v2/alerts`: firing, silenced or inhibited. */
export function fromAmAlerts(a: AmAlertV2[], rules: AlertRules, known: Known): Alert[] {
  return a.filter(isKept(rules)).map((alert) => ({
    fp: alert.fingerprint,
    ...alertFields(alert.labels, alert.annotations, rules, known),
    since: Date.parse(alert.startsAt),
    state: amState(alert.status),
    silencedBy: alert.status.silencedBy,
    inhibitedBy: alert.status.inhibitedBy,
  }));
}

/** The id of an alert Alertmanager has no fingerprint for: its sorted label set. */
const labelSetId = (labels: Record<string, string>) =>
  Object.keys(labels)
    .sort()
    .map((label) => `${label}=${labels[label]}`)
    .join(',');

function promAlerts(
  r: PromAlertsResponse,
  state: 'pending' | 'firing',
  rules: AlertRules,
  known: Known
): Alert[] {
  return r.data.alerts
    .filter((alert) => alert.state === state)
    .filter(isKept(rules))
    .map((alert) => ({
      fp: labelSetId(alert.labels),
      ...alertFields(alert.labels, alert.annotations, rules, known),
      since: Date.parse(alert.activeAt),
      state,
      // Prometheus knows no silence.
      silencedBy: [],
    }));
}

/**
 * The pending alerts of `GET /api/v1/alerts`; firing ones come from Alertmanager. A pending alert
 * has no Alertmanager fingerprint yet: its id is its sorted label set.
 */
export const fromPromAlerts = (r: PromAlertsResponse, rules: AlertRules, known: Known): Alert[] =>
  promAlerts(r, 'pending', rules, known);

/** The firing ones, with the same id: what Alertmanager should hold too. */
export const fromPromFiring = (r: PromAlertsResponse, rules: AlertRules, known: Known): Alert[] =>
  promAlerts(r, 'firing', rules, known);

/**
 * The pending and the firing alerts of `GET /api/v1/alerts`, as the rules see them. In the order of
 * their labels: Prometheus has none, and the same answer must give the same list. Those the site
 * ignores stay, flagged: "nothing fires" would be false.
 */
export function fromRuleAlerts(
  r: PromAlertsResponse,
  rules: AlertRules,
  known: Known
): RuleAlert[] {
  const kept = isKept(rules);
  return r.data.alerts
    .flatMap((alert) =>
      alert.state === 'pending' || alert.state === 'firing'
        ? [{ ...alert, state: alert.state }]
        : []
    )
    .map((alert) => {
      const { state, labels, annotations } = alert;
      const { name, severity, host } = alertFields(labels, annotations, rules, known);
      // NaN when there is none, and negative for the zero time of Go: neither is a time.
      const ended = Date.parse(alert.keepFiringSince ?? '');
      const found: RuleAlert = {
        name,
        severity,
        host,
        state,
        activeAt: Date.parse(alert.activeAt),
        keepFiringSince: ended > 0 ? ended : null,
        ignored: !kept(alert),
        labels,
      };
      return { id: labelSetId(labels), found };
    })
    .sort((a, b) => a.id.localeCompare(b.id) || a.found.activeAt - b.found.activeAt)
    .map(({ found }) => found);
}

/** The silences of `GET /api/v2/silences`. */
export function fromSilences(s: AmSilenceV2[]): Silence[] {
  return s.map((silence) => ({
    id: silence.id,
    matchers: silence.matchers.map((m) => ({ ...m, isEqual: m.isEqual ?? true })),
    createdBy: silence.createdBy ?? null,
    comment: silence.comment ?? null,
    startsAt: Date.parse(silence.startsAt),
    endsAt: Date.parse(silence.endsAt),
    state: silence.status.state,
  }));
}
