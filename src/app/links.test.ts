import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LIVE_DEFAULTS } from '../config';
import {
  alertmanagerAlertUrl,
  alertmanagerUrl,
  exploreUrl,
  grafanaUrl,
  prometheusUrl,
} from './links';

const { links } = DEFAULT_CONFIG;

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

  it('filters the Alertmanager alerts on the host, whatever the end of its URL', () => {
    const filter = '/#/alerts?filter=%7Bhost%3D%22c017%22%7D';
    expect(alertmanagerUrl(links, 'c017')).toBe(`http://mg1:9093${filter}`);
    expect(alertmanagerUrl({ ...links, alertmanager: 'http://mg1:9093/' }, 'c017')).toBe(
      `http://mg1:9093${filter}`
    );
  });

  it('opens the whole Alertmanager alert list without a host', () => {
    expect(alertmanagerUrl(links)).toBe('http://mg1:9093/#/alerts');
  });

  it('filters the Alertmanager alerts on one alert, by name and host', () => {
    const filter = (f: string) => `http://mg1:9093/#/alerts?filter=${encodeURIComponent(f)}`;
    expect(alertmanagerAlertUrl(links, 'NodeDown', 'c017')).toBe(
      filter('{alertname="NodeDown", host="c017"}')
    );
    expect(alertmanagerAlertUrl(links, 'NodeDown', null)).toBe(filter('{alertname="NodeDown"}'));
  });
});

describe('prometheusUrl', () => {
  const expected = 'http://mg1:9090/query?g0.expr=%7Binstance%3D%22c017%22%7D';

  it('queries the instance of the host', () => {
    expect(prometheusUrl(links, 'c017')).toBe(expected);
  });

  it('ignores a trailing slash on the link', () => {
    expect(prometheusUrl({ ...links, prometheus: 'http://mg1:9090/' }, 'c017')).toBe(expected);
  });
});

describe('a link that is not set', () => {
  it('leads nowhere, and leaves the others as they are', () => {
    const { links: none } = LIVE_DEFAULTS;
    expect(grafanaUrl(none, 'c017')).toBeNull();
    expect(exploreUrl(none, '{}')).toBeNull();
    expect(alertmanagerUrl(none)).toBeNull();
    expect(alertmanagerUrl({ ...links, alertmanager: null }, 'c017')).toBeNull();
    expect(alertmanagerAlertUrl(none, 'NodeDown', 'c017')).toBeNull();
    expect(prometheusUrl(none, 'c017')).toBeNull();
    expect(prometheusUrl({ ...links, alertmanager: null }, 'c017')).toBe(
      prometheusUrl(links, 'c017')
    );
  });
});
