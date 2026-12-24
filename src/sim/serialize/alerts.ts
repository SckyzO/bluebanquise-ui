// Alertmanager and Prometheus: the alerts, the silences of the world.
import { hostMatcher } from '../../data/silences';
import type { AmAlertV2, AmSilenceV2, PromAlertsResponse } from '../../data/wire';
import { fingerprint, labelsOf, silenceState, suppressions } from '../alerts';
import { forMs } from '../rules';
import type { SimAlert, World } from '../world';

const iso = (ms: number) => new Date(ms).toISOString();

const annotations = (a: SimAlert) => ({ summary: a.summary });

// Prometheus sends an alert again before it times out: Alertmanager resolves it 4 minutes later
// when it does not.
const TIMEOUT = 240e3;

/** `GET /api/v2/alerts`: the firing alerts, with what suppresses them. Pending ones never get here. */
export function amAlerts(w: World, now: number): AmAlertV2[] {
  const out: AmAlertV2[] = [];
  for (const [a, { silencedBy, inhibitedBy }] of suppressions(w, now)) {
    out.push({
      fingerprint: fingerprint(a),
      labels: labelsOf(a),
      annotations: annotations(a),
      receivers: [{ name: 'default' }],
      startsAt: iso(a.since),
      endsAt: iso(now + TIMEOUT),
      updatedAt: iso(now),
      status: {
        state: silencedBy.length + inhibitedBy.length > 0 ? 'suppressed' : 'active',
        silencedBy,
        inhibitedBy,
        mutedBy: [],
      },
    });
  }
  return out;
}

/** `GET /api/v2/silences`. */
export function amSilences(w: World, now: number): AmSilenceV2[] {
  return w.silences.map((s) => ({
    id: s.id,
    status: { state: silenceState(s, now) },
    updatedAt: iso(s.updatedAt),
    matchers: [
      ...(s.matchers.alertname === undefined
        ? []
        : [{ name: 'alertname', value: s.matchers.alertname, isRegex: false, isEqual: true }]),
      ...(s.matchers.hosts === undefined ? [] : [hostMatcher(s.matchers.hosts)]),
    ],
    startsAt: iso(s.startsAt),
    endsAt: iso(s.endsAt),
    createdBy: s.createdBy,
    comment: s.comment,
    annotations: {},
  }));
}

// When the condition of the alert began: a firing one waited its rule's `for` before it fired. One
// the Director fires early waited less, and is dated as if it had waited it all.
const activeAt = (a: SimAlert) => (a.state === 'pending' ? a.since : a.since - forMs(a));

/** Prometheus `GET /api/v1/alerts`: every alert it holds, pending and firing. */
export function promAlerts(w: World): PromAlertsResponse {
  return {
    status: 'success',
    data: {
      alerts: w.alerts.map((a) => ({
        labels: labelsOf(a),
        annotations: annotations(a),
        state: a.state,
        activeAt: iso(activeAt(a)),
        value: '1e+00',
      })),
    },
  };
}
