import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LIVE_DEFAULTS } from '../config';
import { DEFAULT_ALERT_RULES, type HostRules } from '../data/hostOf';
import type { Alert } from '../data/model';
import {
  alertmanagerAlertUrl,
  alertmanagerHostUrl,
  alertmanagerUrl,
  exploreUrl,
  grafanaUrl,
  prometheusAlertsUrl,
  prometheusUrl,
} from './links';

const { links } = DEFAULT_CONFIG;

const filtered = (filter: string) =>
  `http://mg1:9093/#/alerts?filter=${encodeURIComponent(filter)}`;

const alertOf = (host: string | null, labels: Record<string, string>): Alert => ({
  fp: 'f',
  name: 'NodeDown',
  severity: 'critical',
  host,
  summary: '',
  since: 0,
  state: 'firing',
  labels: { alertname: 'NodeDown', ...labels },
});

describe('deep links', () => {
  it('opens the Grafana dashboard on the host', () => {
    expect(grafanaUrl(links, 'c017')).toBe('http://mg1:3000/d/bb-node/node?var-host=c017');
  });

  it('keeps the query a Grafana URL already has', () => {
    const url = grafanaUrl({ ...links, grafana: 'http://g/d/x?orgId=2' }, 'c017')!;
    expect(new URL(url).searchParams.get('orgId')).toBe('2');
    expect(new URL(url).searchParams.get('var-host')).toBe('c017');
  });

  it('opens Explore on a LogQL query, in the panes parameter', () => {
    const logql = '{job="systemd-journal", host=~"g04.*"}';
    const url = new URL(exploreUrl(links, logql)!);
    expect(url.origin + url.pathname).toBe('http://mg1:3000/explore');
    expect(url.searchParams.get('schemaVersion')).toBe('1');
    const panes = JSON.parse(url.searchParams.get('panes')!) as Record<
      string,
      { queries: { expr: string }[] }
    >;
    expect(Object.values(panes)[0]!.queries[0]!.expr).toBe(logql);
  });

  it('opens the whole Alertmanager alert list, whatever the end of its URL', () => {
    expect(alertmanagerUrl(links)).toBe('http://mg1:9093/#/alerts');
    expect(alertmanagerUrl({ ...links, alertmanager: 'http://mg1:9093/' })).toBe(
      'http://mg1:9093/#/alerts'
    );
  });
});

describe('alertmanagerHostUrl', () => {
  const url = (host: string, alerts: Alert[], rules: HostRules = DEFAULT_ALERT_RULES) =>
    alertmanagerHostUrl(links, host, alerts, rules);
  const byHost = alertOf('c017', { host: 'c017' });
  const byNode = alertOf('c017', { node: 'c017', instance: 'mg1:9341' });
  const byInstance = alertOf('c017', { instance: 'c017:9100' });
  const byBmc = alertOf('c017', { instance: 'c017-bmc' });

  it('filters on the label the alerts of the host are named by', () => {
    expect(url('c017', [byHost, byHost])).toBe(filtered('{host="c017"}'));
    expect(url('c017', [byNode])).toBe(filtered('{host="", node="c017"}'));
  });

  it('filters on every instance of the host when they come from instance', () => {
    expect(url('c017', [byInstance, byBmc])).toBe(
      filtered('{host="", node="", instance=~"c017(-bmc)?(:[0-9]+)?"}')
    );
    expect(url('login.a', [alertOf('login.a', { instance: 'login.a:9100' })])).toBe(
      filtered(String.raw`{host="", node="", instance=~"login\\.a(-bmc)?(:[0-9]+)?"}`)
    );
  });

  it('filters on the first label of the site with no alert, and on instance without one', () => {
    expect(url('c017', [])).toBe(filtered('{host="c017"}'));
    expect(url('c017', [], { labels: ['nodename', 'host'], bmcName: '{host}-bmc' })).toBe(
      filtered('{nodename="c017"}')
    );
    expect(url('c017', [], { labels: [], bmcName: 'bmc-{host}' })).toBe(
      filtered('{instance=~"(c017|bmc-c017)(:[0-9]+)?"}')
    );
  });

  it('opens the whole list when a filter would hide some of the alerts', () => {
    expect(url('c017', [byHost, byInstance])).toBe('http://mg1:9093/#/alerts');
    expect(url('c017', [byHost, byNode])).toBe('http://mg1:9093/#/alerts');
  });

  it('ignores a trailing slash on the link', () => {
    const slash = { ...links, alertmanager: 'http://mg1:9093/' };
    expect(alertmanagerHostUrl(slash, 'c017', [byHost], DEFAULT_ALERT_RULES)).toBe(
      filtered('{host="c017"}')
    );
  });
});

describe('alertmanagerAlertUrl', () => {
  const url = (alert: Alert) => alertmanagerAlertUrl(links, alert, DEFAULT_ALERT_RULES);

  it('filters on the name and on the label that names the host, with its value as it is', () => {
    expect(url(alertOf('c017', { host: 'c017' }))).toBe(
      filtered('{alertname="NodeDown", host="c017"}')
    );
    expect(url(alertOf('c017', { node: 'c017', instance: 'mg1:9341' }))).toBe(
      filtered('{alertname="NodeDown", node="c017"}')
    );
    expect(url(alertOf('c017', { instance: 'c017-bmc:9290' }))).toBe(
      filtered('{alertname="NodeDown", instance="c017-bmc:9290"}')
    );
  });

  it('filters on the name alone with no host, even when a label names a machine', () => {
    expect(url(alertOf(null, {}))).toBe(filtered('{alertname="NodeDown"}'));
    // One of `alerts.clusterWide`: mg1 only measures it.
    expect(url(alertOf(null, { instance: 'mg1:9341' }))).toBe(filtered('{alertname="NodeDown"}'));
  });

  it('escapes a quote and a backslash', () => {
    expect(url({ ...alertOf(null, {}), name: String.raw`a"b\c` })).toBe(
      filtered(String.raw`{alertname="a\"b\\c"}`)
    );
  });
});

describe('prometheusAlertsUrl', () => {
  it('opens the alerts page of Prometheus, whatever ends the link', () => {
    expect(prometheusAlertsUrl(links)).toBe('http://mg1:9090/alerts');
    const under = { ...links, prometheus: 'https://mg1/prometheus/' };
    expect(prometheusAlertsUrl(under)).toBe('https://mg1/prometheus/alerts');
  });
});

describe('prometheusUrl', () => {
  const expected = `http://mg1:9090/query?g0.expr=${encodeURIComponent(
    '{host="c017"} or {host="",node="c017"} or {host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"}'
  )}`;

  it('queries every series of the host', () => {
    expect(prometheusUrl(links, 'c017', DEFAULT_ALERT_RULES)).toBe(expected);
  });

  it('ignores a trailing slash on the link', () => {
    const slash = { ...links, prometheus: 'http://mg1:9090/' };
    expect(prometheusUrl(slash, 'c017', DEFAULT_ALERT_RULES)).toBe(expected);
  });
});

describe('a link that is not set', () => {
  it('leads nowhere, and leaves the others as they are', () => {
    const { links: none } = LIVE_DEFAULTS;
    expect(grafanaUrl(none, 'c017')).toBeNull();
    expect(exploreUrl(none, '{}')).toBeNull();
    expect(alertmanagerUrl(none)).toBeNull();
    const alert = alertOf('c017', { host: 'c017' });
    expect(alertmanagerHostUrl(none, 'c017', [alert], DEFAULT_ALERT_RULES)).toBeNull();
    expect(alertmanagerAlertUrl(none, alert, DEFAULT_ALERT_RULES)).toBeNull();
    expect(prometheusUrl(none, 'c017', DEFAULT_ALERT_RULES)).toBeNull();
    expect(prometheusAlertsUrl(none)).toBeNull();
    const noAlertmanager = { ...links, alertmanager: null };
    expect(prometheusUrl(noAlertmanager, 'c017', DEFAULT_ALERT_RULES)).toBe(
      prometheusUrl(links, 'c017', DEFAULT_ALERT_RULES)
    );
  });
});
