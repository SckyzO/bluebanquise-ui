import { describe, expect, it } from 'vitest';
import { relayRoute, TOOL_NAMES } from './paths';

describe('relayRoute', () => {
  it.each([
    ['alertmanager/api/v2/alerts', 'alertmanager', 'api/v2/alerts', 'viewer'],
    ['alertmanager/api/v2/silences', 'alertmanager', 'api/v2/silences', 'viewer'],
    ['prometheus/api/v1/query', 'prometheus', 'api/v1/query', 'viewer'],
    ['prometheus/api/v1/query_range', 'prometheus', 'api/v1/query_range', 'viewer'],
    ['prometheus/api/v1/alerts', 'prometheus', 'api/v1/alerts', 'viewer'],
    ['prometheus/api/v1/rules', 'prometheus', 'api/v1/rules', 'viewer'],
    ['loki/loki/api/v1/query_range', 'loki', 'loki/api/v1/query_range', 'operator'],
    ['loki/loki/api/v1/label/app/values', 'loki', 'loki/api/v1/label/app/values', 'operator'],
    ['slurmrestd/jobs', 'slurmrestd', 'jobs', 'operator'],
  ])('knows %s', (rest, tool, path, level) => {
    expect(relayRoute(rest)).toEqual({ tool, path, level });
  });

  it.each([
    'prometheus/api/v1/rules/x',
    'prometheus/api/v1/targets',
    'prometheus/api/v1/status/config',
    'prometheus/api/v1/series',
    'alertmanager/api/v2/status',
    'prometheus/api/v1/../v1/query',
    'prometheus/api%2Fv1/query',
    'prometheus/api/v1/query/',
    'prometheus//api/v1/query',
    'loki/loki/api/v1/label/a-b/values',
    'loki/loki/api/v1/label/a%2Fb/values',
    'slurmrestd/slurm/v0.0.46/jobs',
    'grafana/api',
    '',
    // One tool's path under another, a line feed after a known path, a slash before it.
    'alertmanager/api/v1/query',
    'prometheus/api/v1/query\n',
    '/prometheus/api/v1/query',
    'loki/loki/api/v1/label/../values',
    'loki/loki/api/v1/label//values',
    'constructor/jobs',
  ])('refuses %j', (rest) => {
    expect(relayRoute(rest)).toBeNull();
  });

  it('names the tools as the errors write them', () => {
    expect(TOOL_NAMES).toEqual({
      alertmanager: 'Alertmanager',
      prometheus: 'Prometheus',
      loki: 'Loki',
      slurmrestd: 'slurmrestd',
    });
  });
});
