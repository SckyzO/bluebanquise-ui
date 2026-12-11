// Alertmanager, Prometheus and Loki: the alerts, the silences and the log lines of the world.
import type {
  AmAlertV2,
  AmSilenceV2,
  LokiQueryResponse,
  PromAlertsResponse,
} from '../../data/wire';
import { fingerprint, labelsOf, silenceState, suppressions } from '../alerts';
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
    matchers: Object.entries(s.matchers).map(([name, value]) => ({
      name,
      value,
      isRegex: false,
      isEqual: true,
    })),
    startsAt: iso(s.startsAt),
    endsAt: iso(s.endsAt),
    createdBy: s.createdBy,
    comment: s.comment,
    annotations: {},
  }));
}

/** Prometheus `GET /api/v1/alerts`: every alert it holds, pending and firing. */
export function promAlerts(w: World): PromAlertsResponse {
  return {
    status: 'success',
    data: {
      alerts: w.alerts.map((a) => ({
        labels: labelsOf(a),
        annotations: annotations(a),
        state: a.state,
        activeAt: iso(a.since),
        value: '1e+00',
      })),
    },
  };
}

/** Loki `query_range`: one stream per host, unit and level. */
export function lokiLogs(w: World): LokiQueryResponse {
  const streams = new Map<string, LokiQueryResponse['data']['result'][number]>();
  for (const l of w.logs) {
    const key = `${l.host}|${l.unit}|${l.level}`;
    let stream = streams.get(key);
    if (stream === undefined) {
      stream = { stream: { host: l.host, unit: l.unit, level: l.level }, values: [] };
      streams.set(key, stream);
    }
    stream.values.push([`${l.ts}000000`, l.text]);
  }
  return { status: 'success', data: { resultType: 'streams', result: [...streams.values()] } };
}
