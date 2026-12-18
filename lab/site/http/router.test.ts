import { describe, expect, it } from 'vitest';
import { matchRoute, type Route } from './router';

const run = () => ({ status: 200, body: null });
const ROUTES: readonly Route[] = [
  { method: 'GET', path: 'api/hosts/:host', level: 'operator', run },
  { method: 'GET', path: 'api/hosts/:host/events', level: 'operator', run },
  { method: 'POST', path: 'api/hosts/:host/probe', level: 'operator', run },
  { method: 'POST', path: 'api/hosts/:host/maintenance', level: 'operator', run },
  { method: 'DELETE', path: 'api/hosts/:host/maintenance', level: 'operator', run },
];

describe('matchRoute', () => {
  it('gives a parameter one segment', () => {
    expect(matchRoute(ROUTES, 'POST', 'api/hosts/c001/probe')).toEqual({
      route: ROUTES[2],
      params: { host: 'c001' },
    });
  });

  it('percent-decodes a parameter', () => {
    expect(matchRoute(ROUTES, 'GET', 'api/hosts/c%30%301')).toEqual({
      route: ROUTES[0],
      params: { host: 'c001' },
    });
  });

  it('does not match a segment that does not decode', () => {
    expect(matchRoute(ROUTES, 'GET', 'api/hosts/%E0%A4%A/events')).toBeNull();
  });

  it('does not match an empty parameter, nor a path with a segment more or less', () => {
    expect(matchRoute(ROUTES, 'GET', 'api/hosts/')).toBeNull();
    expect(matchRoute(ROUTES, 'GET', 'api/hosts')).toBeNull();
    expect(matchRoute(ROUTES, 'GET', 'api/hosts/c001/events/')).toBeNull();
  });

  it('gives the other methods of a path that has no route for this one', () => {
    expect(matchRoute(ROUTES, 'DELETE', 'api/hosts/c001/probe')).toEqual({ allow: ['POST'] });
    expect(matchRoute(ROUTES, 'GET', 'api/hosts/c001/maintenance')).toEqual({
      allow: ['POST', 'DELETE'],
    });
  });
});
