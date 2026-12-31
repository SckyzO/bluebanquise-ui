// Where every deep link leads, built from the links of config.json: null for a link that is not
// set, and the page leaves out what would lead there.
import type { Config, LogsConfig } from '../config';
import { hostBranches, hostLabelOf, type HostRules } from '../data/hostOf';
import { formatMatchers, type AlertMatcher } from '../data/matchers';
import type { Alert } from '../data/model';
import { hostSeriesQuery } from '../data/promql';

/** The Grafana node dashboard, on the host. */
export function grafanaUrl(links: Config['links'], host: string): string | null {
  if (links.grafana === null) return null;
  const url = new URL(links.grafana);
  url.searchParams.set('var-host', host);
  return url.toString();
}

/**
 * Grafana Explore on LogQL queries, side by side, in the URL shape Grafana documents for links from
 * outside: `panes` is a JSON object of panes, `schemaVersion` is 1. `range` is a value of `RANGES`.
 * Null also with no query, or on a site that does not say which source of its Grafana is Loki:
 * Explore would open its default one, which cannot read LogQL.
 */
export function exploreUrl(
  links: Config['links'],
  logs: LogsConfig,
  run: readonly string[],
  range: string
): string | null {
  if (links.explore === null || logs.datasource === null || run.length === 0) return null;
  const url = new URL(links.explore);
  const datasource = { type: 'loki', uid: logs.datasource };
  const queries = run.map((expr, i) => ({
    refId: String.fromCharCode('A'.charCodeAt(0) + i),
    expr,
    queryType: 'range',
    datasource,
  }));
  url.searchParams.set(
    'panes',
    JSON.stringify({
      a: { datasource: datasource.uid, queries, range: { from: `now-${range}`, to: 'now' } },
    })
  );
  url.searchParams.set('schemaVersion', '1');
  return url.toString();
}

/** The Alertmanager alert list. */
export function alertmanagerUrl(links: Config['links']): string | null {
  if (links.alertmanager === null) return null;
  return `${links.alertmanager.replace(/\/+$/, '')}/#/alerts`;
}

/** The Alertmanager alert list, filtered: every matcher holds, as its filter has no "or". */
function alertmanagerFilterUrl(links: Config['links'], matchers: AlertMatcher[]): string | null {
  const list = alertmanagerUrl(links);
  if (list === null) return null;
  return `${list}?filter=${encodeURIComponent(`{${formatMatchers(matchers)}}`)}`;
}

/**
 * The Alertmanager alert list, filtered on the label that names the host in its alerts, or on the
 * first one of the site when it has none. `alerts` are the host's. When they do not all use the
 * same label, the whole list: a filter would hide some of them without a word.
 */
export function alertmanagerHostUrl(
  links: Config['links'],
  host: string,
  alerts: readonly Alert[],
  rules: HostRules
): string | null {
  const labels = new Set(alerts.map((a) => hostLabelOf(a.labels, rules)));
  if (labels.size > 1) return alertmanagerUrl(links);
  const branches = hostBranches(host, rules);
  const [label = branches[0].label] = labels;
  const branch = branches.find((b) => b.label === label);
  return branch === undefined
    ? alertmanagerUrl(links)
    : alertmanagerFilterUrl(links, branch.matchers);
}

/** The Alertmanager alert list, filtered on one alert: its name, and the label that names its host. */
export function alertmanagerAlertUrl(
  links: Config['links'],
  alert: Pick<Alert, 'name' | 'labels' | 'host'>,
  rules: HostRules
): string | null {
  // An alert about no host can carry a machine's name all the same: the one that measures it.
  const label = alert.host === null ? null : hostLabelOf(alert.labels, rules);
  return alertmanagerFilterUrl(links, [
    { name: 'alertname', op: '=', value: alert.name },
    ...(label === null ? [] : [{ name: label, op: '=' as const, value: alert.labels[label] }]),
  ]);
}

/** The alerts page of Prometheus: its alert rules, with what they alert on. */
export function prometheusAlertsUrl(links: Config['links']): string | null {
  if (links.prometheus === null) return null;
  return `${links.prometheus.replace(/\/+$/, '')}/alerts`;
}

/**
 * The Prometheus expression browser on every series of the host. The page is /graph, not /query:
 * Prometheus 2 has no /query, and Prometheus 3 sends /graph there with its expression.
 */
export function prometheusUrl(
  links: Config['links'],
  host: string,
  rules: HostRules
): string | null {
  if (links.prometheus === null) return null;
  const base = links.prometheus.replace(/\/+$/, '');
  return `${base}/graph?g0.expr=${encodeURIComponent(hostSeriesQuery(host, rules))}`;
}
