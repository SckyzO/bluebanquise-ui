import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../config';
import { alertmanagerUrl, exploreUrl, grafanaUrl } from './links';

const { links } = DEFAULT_CONFIG;

describe('host deep links', () => {
  it('opens the Grafana dashboard on the host', () => {
    expect(grafanaUrl(links, 'c017')).toBe('http://mg1:3000/d/bb-node/node?var-host=c017');
  });

  it('keeps the query a Grafana URL already has', () => {
    const url = grafanaUrl({ ...links, grafana: 'http://g/d/x?orgId=2' }, 'c017');
    expect(new URL(url).searchParams.get('orgId')).toBe('2');
    expect(new URL(url).searchParams.get('var-host')).toBe('c017');
  });

  it('queries the Loki logs of the host in Explore', () => {
    const url = new URL(exploreUrl(links, 'c017'));
    expect(url.origin + url.pathname).toBe('http://mg1:3000/explore');
    expect(url.searchParams.get('query')).toBe('{host="c017"}');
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
});
