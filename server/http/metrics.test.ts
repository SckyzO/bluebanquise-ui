import { describe, expect, it } from 'vitest';
import { createMetrics } from './metrics';

const HEADER = [
  '# HELP bbui_http_requests_total HTTP requests answered, by route and status code.',
  '# TYPE bbui_http_requests_total counter',
].join('\n');

describe('createMetrics', () => {
  it('renders only the header when nothing was counted', () => {
    expect(createMetrics().render()).toBe(`${HEADER}\n`);
  });

  it('renders one line per route and code, sorted, ending with a newline', () => {
    const metrics = createMetrics();
    metrics.count('page', 200);
    metrics.count('other', 404);
    metrics.count('page', 200);
    metrics.count('asset', 304);
    expect(metrics.render()).toBe(
      `${HEADER}\n` +
        'bbui_http_requests_total{route="asset",code="304"} 1\n' +
        'bbui_http_requests_total{route="other",code="404"} 1\n' +
        'bbui_http_requests_total{route="page",code="200"} 2\n',
    );
  });

  it('sorts the codes of one route', () => {
    const metrics = createMetrics();
    metrics.count('page', 404);
    metrics.count('page', 200);
    const lines = metrics.render().split('\n');
    expect(lines[2]).toContain('code="200"');
    expect(lines[3]).toContain('code="404"');
  });
});
