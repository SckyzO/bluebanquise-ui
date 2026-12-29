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
        'bbui_http_requests_total{route="page",code="200"} 2\n'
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

  it('counts the relay apart, sorted by tool then code', () => {
    const metrics = createMetrics();
    metrics.count('page', 200);
    metrics.countRelay('prometheus', 502);
    metrics.countRelay('loki', 200);
    metrics.countRelay('prometheus', 200);
    metrics.countRelay('prometheus', 502);
    expect(metrics.render()).toBe(
      `${HEADER}\n` +
        'bbui_http_requests_total{route="page",code="200"} 1\n' +
        '# HELP bbui_relay_requests_total Requests to the relay, by tool and status code answered.\n' +
        '# TYPE bbui_relay_requests_total counter\n' +
        'bbui_relay_requests_total{tool="loki",code="200"} 1\n' +
        'bbui_relay_requests_total{tool="prometheus",code="200"} 1\n' +
        'bbui_relay_requests_total{tool="prometheus",code="502"} 2\n'
    );
  });

  it("shows the store's revision once it is known, 0 included, and the last one given", () => {
    const metrics = createMetrics();
    const gauge = (value: number) =>
      `${HEADER}\n` +
      '# HELP bbui_store_revision Revision of the store: each write that changes it adds one.\n' +
      '# TYPE bbui_store_revision gauge\n' +
      `bbui_store_revision ${value}\n`;
    expect(metrics.render()).not.toContain('bbui_store_revision');
    metrics.setRevision(0);
    expect(metrics.render()).toBe(gauge(0));
    metrics.setRevision(412);
    expect(metrics.render()).toBe(gauge(412));
  });

  it('shows the worker as it is now, and nothing of it on a site without one', () => {
    const metrics = createMetrics();
    expect(metrics.render()).not.toContain('worker');
    const worker = {
      leader: false,
      lastTick: null as number | null,
      readErrors: [
        ['slurm', 0],
        ['alertmanager', 2],
      ] as [string, number][],
    };
    metrics.watchWorker(() => worker);
    const errors =
      '# HELP bbui_pack_read_errors_total Reads of the worker that gave nothing, by source.\n' +
      '# TYPE bbui_pack_read_errors_total counter\n' +
      'bbui_pack_read_errors_total{pack="slurm"} 0\n' +
      'bbui_pack_read_errors_total{pack="alertmanager"} 2\n';
    const leader =
      '# HELP bbui_worker_leader Whether this server does the work of the store: 1, else 0.\n' +
      '# TYPE bbui_worker_leader gauge\n';
    expect(metrics.render()).toBe(`${HEADER}\n${leader}bbui_worker_leader 0\n${errors}`);
    worker.leader = true;
    worker.lastTick = 1_766_000_000_500;
    expect(metrics.render()).toBe(
      `${HEADER}\n${leader}bbui_worker_leader 1\n` +
        '# HELP bbui_worker_last_tick_timestamp_seconds When the worker last ended a tick.\n' +
        '# TYPE bbui_worker_last_tick_timestamp_seconds gauge\n' +
        `bbui_worker_last_tick_timestamp_seconds 1766000000.5\n${errors}`
    );
  });
});
