import { describe, expect, it } from 'vitest';
import { readLinks } from './links';
import { SiteError } from './site';

describe('readLinks', () => {
  it('reads the three links', () => {
    expect(
      readLinks({
        LAB_LINK_GRAFANA: 'http://127.0.0.1:18300',
        LAB_LINK_PROMETHEUS: 'http://127.0.0.1:19090',
        LAB_LINK_ALERTMANAGER: 'https://127.0.0.1:19093',
      })
    ).toEqual({
      grafana: 'http://127.0.0.1:18300',
      prometheus: 'http://127.0.0.1:19090',
      alertmanager: 'https://127.0.0.1:19093',
    });
  });

  it('gives null for what is not set', () => {
    expect(readLinks({})).toEqual({ grafana: null, prometheus: null, alertmanager: null });
  });

  it('gives null for an empty value', () => {
    expect(readLinks({ LAB_LINK_GRAFANA: '' }).grafana).toBeNull();
  });

  it('refuses a value that is not an http URL', () => {
    expect(() => readLinks({ LAB_LINK_GRAFANA: 'ftp://x' })).toThrow(SiteError);
    expect(() => readLinks({ LAB_LINK_GRAFANA: 'ftp://x' })).toThrow(
      'LAB_LINK_GRAFANA must be an http URL, got "ftp://x"'
    );
    expect(() => readLinks({ LAB_LINK_PROMETHEUS: 'nope' })).toThrow(
      'LAB_LINK_PROMETHEUS must be an http URL, got "nope"'
    );
  });
});
