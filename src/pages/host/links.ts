// Where the deep links of a host page lead, built from the links of config.json. The POC opens
// nothing: the page shows the target in a toast.
import type { Config } from '../../config';

/** The Grafana node dashboard, on the host. */
export function grafanaUrl(links: Config['links'], host: string): string {
  const url = new URL(links.grafana);
  url.searchParams.set('var-host', host);
  return url.toString();
}

/** Grafana Explore, on the Loki logs of the host. */
export function exploreUrl(links: Config['links'], host: string): string {
  const url = new URL(links.explore);
  url.searchParams.set('query', `{host="${host}"}`);
  return url.toString();
}

/** The Alertmanager alert list, filtered on the host when there is one. */
export function alertmanagerUrl(links: Config['links'], host?: string): string {
  const base = links.alertmanager.replace(/\/+$/, '');
  if (host === undefined) return `${base}/#/alerts`;
  return `${base}/#/alerts?filter=${encodeURIComponent(`{host="${host}"}`)}`;
}
