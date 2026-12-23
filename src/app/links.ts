// Where every deep link leads, built from the links of config.json: null for a link that is not
// set, and the page leaves out what would lead there.
import type { Config } from '../config';

/** The Grafana node dashboard, on the host. */
export function grafanaUrl(links: Config['links'], host: string): string | null {
  if (links.grafana === null) return null;
  const url = new URL(links.grafana);
  url.searchParams.set('var-host', host);
  return url.toString();
}

/**
 * Grafana Explore on a LogQL query, in the URL shape Grafana documents for links from outside:
 * `panes` is a JSON object of panes, `schemaVersion` is 1. The POC knows no datasource uid, so it
 * names the datasource `loki`. The range is the last hour.
 */
export function exploreUrl(links: Config['links'], logql: string): string | null {
  if (links.explore === null) return null;
  const url = new URL(links.explore);
  const datasource = { type: 'loki', uid: 'loki' };
  url.searchParams.set(
    'panes',
    JSON.stringify({
      a: {
        datasource: datasource.uid,
        queries: [{ refId: 'A', expr: logql, queryType: 'range', datasource }],
        range: { from: 'now-1h', to: 'now' },
      },
    })
  );
  url.searchParams.set('schemaVersion', '1');
  return url.toString();
}

/** The Alertmanager alert list, filtered on the host when there is one. */
export function alertmanagerUrl(links: Config['links'], host?: string): string | null {
  if (links.alertmanager === null) return null;
  const base = links.alertmanager.replace(/\/+$/, '');
  if (host === undefined) return `${base}/#/alerts`;
  return `${base}/#/alerts?filter=${encodeURIComponent(`{host="${host}"}`)}`;
}

/** The Alertmanager alert list, filtered on one alert: its name, and its host when it has one. */
export function alertmanagerAlertUrl(
  links: Config['links'],
  name: string,
  host: string | null
): string | null {
  if (links.alertmanager === null) return null;
  const base = links.alertmanager.replace(/\/+$/, '');
  const matchers = [`alertname="${name}"`, ...(host === null ? [] : [`host="${host}"`])];
  return `${base}/#/alerts?filter=${encodeURIComponent(`{${matchers.join(', ')}}`)}`;
}

/** The Prometheus expression browser on the series of the host. */
export function prometheusUrl(links: Config['links'], host: string): string | null {
  if (links.prometheus === null) return null;
  const base = links.prometheus.replace(/\/+$/, '');
  return `${base}/query?g0.expr=${encodeURIComponent(`{instance="${host}"}`)}`;
}
